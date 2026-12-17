import { createHash } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { and, asc, count, desc, eq, gte, isNull, like, lte, or, sql } from 'drizzle-orm'
import type { Readable } from 'node:stream'
import { env } from '../config.js'
import { db } from '../db/index.js'
import { adCampaigns, adCreatives, adSlots, adStatsDaily, categories, users } from '../db/schema/index.js'
import {
  AD_SLOT_SEED,
  clickThroughRate,
  dimensionsMismatch,
  displayStatus,
  isServable,
  isUuid,
  normalizeDestinationUrl,
  orderAdCategories,
  pickUniqueInfeedAds,
  rangesOverlap,
  type AdDisplayStatus,
  type AdSlotSlug,
} from '../lib/ads.js'
import { cacheGet, cacheSet, invalidatePublicContent, publicCacheKey } from '../lib/cache.js'
import { badRequest, conflict, notFound } from '../lib/errors.js'
import { ImageReject, inspectImage } from '../lib/image-file.js'
import { newId } from '../lib/ids.js'
import { paginateMeta } from '../lib/pagination.js'
import { luandaDay, shiftDay } from './analytics.js'
import { writeAuditLog } from './audit.js'
import type { AuthUser } from './auth.js'

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const MAX_BYTES = 8 * 1024 * 1024
const PUBLIC_ADS_TTL = 15

type CreativeInput = {
  filename: string
  mimetype: string
  file: Readable
}

export type CampaignInput = {
  name: string
  advertiser: string
  slotId: string
  destinationUrl: string
  altText: string
  openInNewTab: boolean
  status: 'active' | 'paused'
  priority: number
  afterCategorySlug?: string | null
  startsAt: string
  endsAt: string
}

function adsRoot() {
  return join(env.mediaRoot, 'ads')
}

function extensionForMime(mime: string) {
  if (mime === 'image/png') return '.png'
  if (mime === 'image/webp') return '.webp'
  if (mime === 'image/gif') return '.gif'
  return '.jpg'
}

async function readUpload(file: Readable) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of file) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > MAX_BYTES) throw badRequest('FILE_TOO_LARGE', 'O ficheiro excede o limite de 8 MB.')
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

function parseDate(value: string, label: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw badRequest('INVALID_DATE', `${label} inválida.`)
  return date
}

function sanitizeText(value: string, max: number) {
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

function creativeUrl(campaignId: string) {
  return `/api/public/ads/creative/${campaignId}`
}

export async function ensureAdSlots() {
  await mkdir(adsRoot(), { recursive: true })
  for (const slot of AD_SLOT_SEED) {
    const [existing] = await db.select().from(adSlots).where(eq(adSlots.slug, slot.slug)).limit(1)
    if (existing) {
      await db
        .update(adSlots)
        .set({
          name: slot.name,
          location: slot.location,
          sortOrder: slot.sortOrder,
        })
        .where(eq(adSlots.id, existing.id))
      continue
    }
    await db.insert(adSlots).values({
      id: slot.id,
      slug: slot.slug,
      name: slot.name,
      location: slot.location,
      recommendedWidth: slot.recommendedWidth,
      recommendedHeight: slot.recommendedHeight,
      sortOrder: slot.sortOrder,
      isActive: true,
    })
  }
  await backfillInfeedCategories()
}

async function activeCategories() {
  const rows = await db
    .select({
      slug: categories.slug,
      name: categories.name,
      sortOrder: categories.sortOrder,
    })
    .from(categories)
    .where(eq(categories.isActive, true))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
  return orderAdCategories(rows)
}

async function backfillInfeedCategories() {
  const [slot] = await db.select().from(adSlots).where(eq(adSlots.slug, 'home_infeed')).limit(1)
  if (!slot) return
  const cats = await activeCategories()
  if (!cats.length) return
  const campaigns = await db
    .select()
    .from(adCampaigns)
    .where(and(eq(adCampaigns.slotId, slot.id), isNull(adCampaigns.deletedAt)))
    .orderBy(desc(adCampaigns.priority), asc(adCampaigns.createdAt))
  const used = new Set(
    campaigns.map((item) => item.afterCategorySlug).filter((slug): slug is string => Boolean(slug)),
  )
  let changed = false
  for (const campaign of campaigns) {
    if (campaign.afterCategorySlug) continue
    const next = cats.find((item) => !used.has(item.slug))
    if (!next) break
    await db
      .update(adCampaigns)
      .set({ afterCategorySlug: next.slug })
      .where(eq(adCampaigns.id, campaign.id))
    used.add(next.slug)
    changed = true
  }
  if (changed) void invalidatePublicContent()
}

async function resolveAfterCategory(slotSlug: string, raw: string | null | undefined) {
  if (slotSlug !== 'home_infeed') return null
  const slug = raw?.trim() ?? ''
  if (!slug) {
    throw badRequest(
      'INFEED_CATEGORY_REQUIRED',
      'Escolha a categoria depois da qual esta publicidade aparece.',
    )
  }
  const [category] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1)
  if (!category || !category.isActive) {
    throw badRequest('INVALID_CATEGORY', 'A categoria indicada não está disponível.')
  }
  return category.slug
}

async function assertInfeedCategoryFree(input: {
  campaignId?: string
  slotId: string
  afterCategorySlug: string | null
  status: string
  startsAt: Date
  endsAt: Date
}) {
  if (!input.afterCategorySlug || input.status !== 'active') return
  const rows = await db
    .select()
    .from(adCampaigns)
    .where(
      and(
        eq(adCampaigns.slotId, input.slotId),
        eq(adCampaigns.afterCategorySlug, input.afterCategorySlug),
        eq(adCampaigns.status, 'active'),
        isNull(adCampaigns.deletedAt),
      ),
    )
  const clash = rows.find(
    (item) =>
      item.id !== input.campaignId &&
      rangesOverlap(input.startsAt, input.endsAt, item.startsAt, item.endsAt),
  )
  if (!clash) return
  const [category] = await db
    .select({ name: categories.name })
    .from(categories)
    .where(eq(categories.slug, input.afterCategorySlug))
    .limit(1)
  throw conflict(
    'INFEED_CATEGORY_TAKEN',
    `Já existe uma campanha activa depois de ${category?.name ?? input.afterCategorySlug}: ${clash.name}. Pause-a ou escolha outra categoria.`,
  )
}

async function getSlot(id: string) {
  const [slot] = await db.select().from(adSlots).where(eq(adSlots.id, id)).limit(1)
  if (!slot) throw notFound('Espaço publicitário não encontrado.')
  return slot
}

async function currentCreative(campaignId: string) {
  const [creative] = await db
    .select()
    .from(adCreatives)
    .where(and(eq(adCreatives.campaignId, campaignId), eq(adCreatives.isCurrent, true)))
    .limit(1)
  return creative ?? null
}

function serializeCampaign(
  row: typeof adCampaigns.$inferSelect,
  slot: typeof adSlots.$inferSelect | null,
  creative: typeof adCreatives.$inferSelect | null,
  actorName?: string | null,
  categoryName?: string | null,
) {
  const status = displayStatus(row)
  return {
    id: row.id,
    slotId: row.slotId,
    slotSlug: slot?.slug ?? null,
    slotName: slot?.name ?? null,
    afterCategorySlug: row.afterCategorySlug,
    afterCategoryName: categoryName ?? null,
    name: row.name,
    advertiser: row.advertiser,
    destinationUrl: row.destinationUrl,
    altText: row.altText,
    openInNewTab: row.openInNewTab,
    adminStatus: row.status,
    status,
    priority: row.priority,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    impressionsTotal: row.impressionsTotal,
    clicksTotal: row.clicksTotal,
    viewableMsTotal: Number(row.viewableMsTotal),
    ctr: clickThroughRate(row.clicksTotal, row.impressionsTotal),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedByName: actorName ?? null,
    creative: creative
      ? {
          id: creative.id,
          originalName: creative.originalName,
          mimeType: creative.mimeType,
          sizeBytes: creative.sizeBytes,
          width: creative.width,
          height: creative.height,
          url: creativeUrl(row.id),
          dimensionWarning: slot
            ? dimensionsMismatch(
                creative.width,
                creative.height,
                slot.recommendedWidth,
                slot.recommendedHeight,
              )
            : false,
        }
      : null,
  }
}

async function loadCampaign(id: string, includeDeleted = false) {
  const [row] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id)).limit(1)
  if (!row || (!includeDeleted && row.deletedAt)) throw notFound('Campanha não encontrada.')
  return row
}

function campaignSummary(current: typeof adCampaigns.$inferSelect) {
  return {
    id: current.id,
    name: current.name,
    advertiser: current.advertiser,
    status: displayStatus(current),
    startsAt: current.startsAt.toISOString(),
    endsAt: current.endsAt.toISOString(),
    priority: current.priority,
    afterCategorySlug: current.afterCategorySlug,
  }
}

export async function listAdSlots() {
  const slots = await db.select().from(adSlots).orderBy(asc(adSlots.sortOrder))
  const campaigns = await db
    .select()
    .from(adCampaigns)
    .where(isNull(adCampaigns.deletedAt))
    .orderBy(desc(adCampaigns.priority), desc(adCampaigns.updatedAt))
  const cats = await activeCategories()

  return slots.map((slot) => {
    const related = campaigns.filter((item) => item.slotId === slot.id)
    if (slot.slug === 'home_infeed') {
      const placements = cats.map((category) => {
        const current =
          related.find((item) => item.afterCategorySlug === category.slug && isServable(item)) ?? null
        return {
          categorySlug: category.slug,
          categoryName: category.name,
          campaign: current ? campaignSummary(current) : null,
        }
      })
      const occupiedCount = placements.filter((item) => item.campaign).length
      return {
        id: slot.id,
        slug: slot.slug,
        name: slot.name,
        location: slot.location,
        recommendedWidth: slot.recommendedWidth,
        recommendedHeight: slot.recommendedHeight,
        isActive: slot.isActive,
        campaignCount: related.length,
        occupied: occupiedCount > 0,
        occupiedCount,
        availableCount: Math.max(0, placements.length - occupiedCount),
        currentCampaign: placements.find((item) => item.campaign)?.campaign ?? null,
        placements,
      }
    }
    const current = related.find((item) => isServable(item)) ?? null
    return {
      id: slot.id,
      slug: slot.slug,
      name: slot.name,
      location: slot.location,
      recommendedWidth: slot.recommendedWidth,
      recommendedHeight: slot.recommendedHeight,
      isActive: slot.isActive,
      campaignCount: related.length,
      occupied: Boolean(current),
      occupiedCount: current ? 1 : 0,
      availableCount: current ? 0 : 1,
      currentCampaign: current ? campaignSummary(current) : null,
      placements: [],
    }
  })
}

export async function updateAdSlot(
  id: string,
  input: { recommendedWidth?: number; recommendedHeight?: number; isActive?: boolean },
  user: AuthUser,
) {
  const slot = await getSlot(id)
  const patch: Partial<typeof adSlots.$inferInsert> = {}
  if (input.recommendedWidth !== undefined) {
    if (input.recommendedWidth < 50 || input.recommendedWidth > 4000) {
      throw badRequest('INVALID_DIMENSIONS', 'A largura recomendada deve estar entre 50 e 4000 px.')
    }
    patch.recommendedWidth = input.recommendedWidth
  }
  if (input.recommendedHeight !== undefined) {
    if (input.recommendedHeight < 40 || input.recommendedHeight > 2000) {
      throw badRequest('INVALID_DIMENSIONS', 'A altura recomendada deve estar entre 40 e 2000 px.')
    }
    patch.recommendedHeight = input.recommendedHeight
  }
  if (input.isActive !== undefined) patch.isActive = input.isActive
  if (Object.keys(patch).length) {
    await db.update(adSlots).set(patch).where(eq(adSlots.id, slot.id))
  }
  await writeAuditLog({
    actorUserId: user.id,
    action: 'ad.slot.update',
    entityType: 'ad_slot',
    entityId: slot.id,
    meta: patch,
  })
  void invalidatePublicContent()
  const [updated] = await listAdSlots().then((items) => items.filter((item) => item.id === slot.id))
  return updated
}

export async function listAdCampaigns(input: {
  page: number
  pageSize: number
  q?: string
  status?: AdDisplayStatus | 'all'
  slotId?: string
  includeDeleted?: boolean
}) {
  const filters = []
  if (!input.includeDeleted && input.status !== 'deleted') filters.push(isNull(adCampaigns.deletedAt))
  if (input.slotId) filters.push(eq(adCampaigns.slotId, input.slotId))
  if (input.q?.trim()) {
    const q = `%${input.q.trim().replace(/[\\%_]/g, '\\$&')}%`
    filters.push(or(like(adCampaigns.name, q), like(adCampaigns.advertiser, q))!)
  }
  const where = filters.length ? and(...filters) : undefined
  const rows = await db
    .select({
      campaign: adCampaigns,
      slot: adSlots,
      actorName: users.name,
    })
    .from(adCampaigns)
    .innerJoin(adSlots, eq(adCampaigns.slotId, adSlots.id))
    .leftJoin(users, eq(adCampaigns.updatedByUserId, users.id))
    .where(where)
    .orderBy(desc(adCampaigns.updatedAt))

  const categoryNames = new Map((await activeCategories()).map((item) => [item.slug, item.name]))
  const serialized = []
  for (const row of rows) {
    const status = displayStatus(row.campaign)
    if (input.status && input.status !== 'all' && status !== input.status) continue
    const creative = await currentCreative(row.campaign.id)
    serialized.push(
      serializeCampaign(
        row.campaign,
        row.slot,
        creative,
        row.actorName,
        row.campaign.afterCategorySlug ? categoryNames.get(row.campaign.afterCategorySlug) : null,
      ),
    )
  }
  const meta = paginateMeta(serialized.length, input.page, input.pageSize)
  const start = (meta.page - 1) * meta.pageSize
  return { items: serialized.slice(start, start + meta.pageSize), ...meta }
}

export async function getAdCampaign(id: string, includeDeleted = true) {
  const row = await loadCampaign(id, includeDeleted)
  const slot = await getSlot(row.slotId)
  const creative = await currentCreative(row.id)
  const [actor] = row.updatedByUserId
    ? await db.select({ name: users.name }).from(users).where(eq(users.id, row.updatedByUserId)).limit(1)
    : []
  const [category] = row.afterCategorySlug
    ? await db
        .select({ name: categories.name })
        .from(categories)
        .where(eq(categories.slug, row.afterCategorySlug))
        .limit(1)
    : []
  return serializeCampaign(row, slot, creative, actor?.name, category?.name)
}

function validateCampaignInput(input: CampaignInput) {
  const name = sanitizeText(input.name, 160)
  const advertiser = sanitizeText(input.advertiser, 160)
  const altText = sanitizeText(input.altText, 255)
  if (name.length < 2) throw badRequest('INVALID_NAME', 'Indique o nome da campanha.')
  if (advertiser.length < 2) throw badRequest('INVALID_ADVERTISER', 'Indique o anunciante.')
  const destinationUrl = normalizeDestinationUrl(input.destinationUrl)
  if (!destinationUrl) {
    throw badRequest('INVALID_URL', 'O URL de destino deve ser http, https ou um caminho interno.')
  }
  const startsAt = parseDate(input.startsAt, 'A data de início')
  const endsAt = parseDate(input.endsAt, 'A data de término')
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw badRequest('INVALID_DATES', 'A data de término deve ser posterior à data de início.')
  }
  if (!Number.isInteger(input.priority) || input.priority < 0 || input.priority > 1000) {
    throw badRequest('INVALID_PRIORITY', 'A prioridade deve ser um número entre 0 e 1000.')
  }
  if (input.status !== 'active' && input.status !== 'paused') {
    throw badRequest('INVALID_STATUS', 'O estado administrativo deve ser activa ou pausada.')
  }
  return { name, advertiser, altText, destinationUrl, startsAt, endsAt }
}

async function storeCreative(campaignId: string, upload: CreativeInput) {
  if (!ALLOWED_MIME.has(upload.mimetype) && upload.mimetype !== 'image/jpg') {
    throw badRequest('INVALID_FILE_TYPE', 'Apenas JPEG, PNG, WebP e GIF são permitidos.')
  }
  const buffer = await readUpload(upload.file)
  let inspected
  try {
    inspected = await inspectImage(buffer)
  } catch (error) {
    if (error instanceof ImageReject && error.code === 'IMAGE_DIMENSIONS') {
      throw badRequest('IMAGE_DIMENSIONS', 'A imagem excede as dimensões permitidas.')
    }
    throw badRequest('INVALID_FILE_TYPE', 'O ficheiro não é uma imagem JPEG, PNG, WebP ou GIF válida.')
  }
  const id = newId()
  const relativeKey = `ads/${id.slice(0, 2)}/${id}${extensionForMime(inspected.mime)}`
  const absolute = join(env.mediaRoot, relativeKey)
  await mkdir(dirname(absolute), { recursive: true })
  await writeFile(absolute, buffer)
  await db.update(adCreatives).set({ isCurrent: false }).where(eq(adCreatives.campaignId, campaignId))
  await db.insert(adCreatives).values({
    id,
    campaignId,
    originalName: upload.filename.slice(0, 255),
    mimeType: inspected.mime,
    sizeBytes: buffer.length,
    width: inspected.width,
    height: inspected.height,
    storageKey: relativeKey,
    isCurrent: true,
  })
  await db.update(adCampaigns).set({ currentCreativeId: id }).where(eq(adCampaigns.id, campaignId))
  return { id, width: inspected.width, height: inspected.height, mimeType: inspected.mime }
}

export async function createAdCampaign(input: CampaignInput, upload: CreativeInput, user: AuthUser) {
  const slot = await getSlot(input.slotId)
  const clean = validateCampaignInput(input)
  const afterCategorySlug = await resolveAfterCategory(slot.slug, input.afterCategorySlug)
  await assertInfeedCategoryFree({
    slotId: slot.id,
    afterCategorySlug,
    status: input.status,
    startsAt: clean.startsAt,
    endsAt: clean.endsAt,
  })
  const id = newId()
  await db.insert(adCampaigns).values({
    id,
    slotId: slot.id,
    name: clean.name,
    advertiser: clean.advertiser,
    destinationUrl: clean.destinationUrl,
    altText: clean.altText,
    openInNewTab: input.openInNewTab,
    status: input.status,
    priority: input.priority,
    afterCategorySlug,
    startsAt: clean.startsAt,
    endsAt: clean.endsAt,
    createdByUserId: user.id,
    updatedByUserId: user.id,
  })
  try {
    await storeCreative(id, upload)
  } catch (error) {
    await db.delete(adCampaigns).where(eq(adCampaigns.id, id))
    throw error
  }
  await writeAuditLog({
    actorUserId: user.id,
    action: 'ad.campaign.create',
    entityType: 'ad_campaign',
    entityId: id,
    meta: { slot: slot.slug, name: clean.name },
  })
  void invalidatePublicContent()
  return getAdCampaign(id)
}

export async function updateAdCampaign(id: string, input: Partial<CampaignInput>, user: AuthUser) {
  const current = await loadCampaign(id)
  const next: CampaignInput = {
    name: input.name ?? current.name,
    advertiser: input.advertiser ?? current.advertiser,
    slotId: input.slotId ?? current.slotId,
    destinationUrl: input.destinationUrl ?? current.destinationUrl,
    altText: input.altText ?? current.altText,
    openInNewTab: input.openInNewTab ?? current.openInNewTab,
    status: (input.status ?? current.status) as 'active' | 'paused',
    priority: input.priority ?? current.priority,
    afterCategorySlug:
      input.afterCategorySlug !== undefined ? input.afterCategorySlug : current.afterCategorySlug,
    startsAt: input.startsAt ?? current.startsAt.toISOString(),
    endsAt: input.endsAt ?? current.endsAt.toISOString(),
  }
  const slot = await getSlot(next.slotId)
  const clean = validateCampaignInput(next)
  const afterCategorySlug = await resolveAfterCategory(slot.slug, next.afterCategorySlug)
  await assertInfeedCategoryFree({
    campaignId: id,
    slotId: slot.id,
    afterCategorySlug,
    status: next.status,
    startsAt: clean.startsAt,
    endsAt: clean.endsAt,
  })
  await db
    .update(adCampaigns)
    .set({
      slotId: next.slotId,
      name: clean.name,
      advertiser: clean.advertiser,
      destinationUrl: clean.destinationUrl,
      altText: clean.altText,
      openInNewTab: next.openInNewTab,
      status: next.status,
      priority: next.priority,
      afterCategorySlug,
      startsAt: clean.startsAt,
      endsAt: clean.endsAt,
      updatedByUserId: user.id,
    })
    .where(eq(adCampaigns.id, id))
  await writeAuditLog({
    actorUserId: user.id,
    action: 'ad.campaign.update',
    entityType: 'ad_campaign',
    entityId: id,
  })
  void invalidatePublicContent()
  return getAdCampaign(id)
}

export async function replaceAdCreative(id: string, upload: CreativeInput, user: AuthUser) {
  await loadCampaign(id)
  await storeCreative(id, upload)
  await db.update(adCampaigns).set({ updatedByUserId: user.id }).where(eq(adCampaigns.id, id))
  await writeAuditLog({
    actorUserId: user.id,
    action: 'ad.campaign.creative',
    entityType: 'ad_campaign',
    entityId: id,
  })
  void invalidatePublicContent()
  return getAdCampaign(id)
}

export async function setAdCampaignStatus(id: string, status: 'active' | 'paused', user: AuthUser) {
  const campaign = await loadCampaign(id)
  const slot = await getSlot(campaign.slotId)
  const afterCategorySlug = await resolveAfterCategory(slot.slug, campaign.afterCategorySlug)
  await assertInfeedCategoryFree({
    campaignId: id,
    slotId: campaign.slotId,
    afterCategorySlug,
    status,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
  })
  await db
    .update(adCampaigns)
    .set({ status, updatedByUserId: user.id })
    .where(eq(adCampaigns.id, id))
  await writeAuditLog({
    actorUserId: user.id,
    action: status === 'paused' ? 'ad.campaign.pause' : 'ad.campaign.activate',
    entityType: 'ad_campaign',
    entityId: id,
  })
  void invalidatePublicContent()
  return getAdCampaign(id)
}

export async function deleteAdCampaign(id: string, user: AuthUser, permanent: boolean) {
  const campaign = await loadCampaign(id, true)
  if (permanent) {
    const creatives = await db.select().from(adCreatives).where(eq(adCreatives.campaignId, id))
    await db.delete(adCampaigns).where(eq(adCampaigns.id, id))
    await Promise.all(
      creatives.map((item) => unlink(join(env.mediaRoot, item.storageKey)).catch(() => undefined)),
    )
    await writeAuditLog({
      actorUserId: user.id,
      action: 'ad.campaign.delete',
      entityType: 'ad_campaign',
      entityId: id,
      meta: { permanent: true, name: campaign.name },
    })
  } else {
    if (campaign.deletedAt) throw notFound('Campanha não encontrada.')
    await db
      .update(adCampaigns)
      .set({ deletedAt: new Date(), status: 'paused', updatedByUserId: user.id })
      .where(eq(adCampaigns.id, id))
    await writeAuditLog({
      actorUserId: user.id,
      action: 'ad.campaign.remove',
      entityType: 'ad_campaign',
      entityId: id,
      meta: { name: campaign.name },
    })
  }
  void invalidatePublicContent()
  return { ok: true }
}

type PublicAd = {
  id: string
  slot: AdSlotSlug
  name: string
  advertiser: string
  destinationUrl: string
  altText: string
  openInNewTab: boolean
  imageUrl: string
  width: number
  height: number
  mimeType: string
  afterCategorySlug?: string | null
}

async function servableCampaigns() {
  const now = new Date()
  const rows = await db
    .select({ campaign: adCampaigns, slot: adSlots, creative: adCreatives })
    .from(adCampaigns)
    .innerJoin(adSlots, eq(adCampaigns.slotId, adSlots.id))
    .innerJoin(
      adCreatives,
      and(eq(adCreatives.campaignId, adCampaigns.id), eq(adCreatives.isCurrent, true)),
    )
    .where(
      and(
        isNull(adCampaigns.deletedAt),
        eq(adCampaigns.status, 'active'),
        eq(adSlots.isActive, true),
        lte(adCampaigns.startsAt, now),
        gte(adCampaigns.endsAt, now),
      ),
    )
    .orderBy(desc(adCampaigns.priority), desc(adCampaigns.updatedAt))

  return rows.filter((row) => normalizeDestinationUrl(row.campaign.destinationUrl))
}

function toPublicAd(row: Awaited<ReturnType<typeof servableCampaigns>>[number]): PublicAd {
  return {
    id: row.campaign.id,
    slot: row.slot.slug as AdSlotSlug,
    name: row.campaign.name,
    advertiser: row.campaign.advertiser,
    destinationUrl: row.campaign.destinationUrl,
    altText: row.campaign.altText || row.campaign.name,
    openInNewTab: row.campaign.openInNewTab,
    imageUrl: creativeUrl(row.campaign.id),
    width: row.creative.width,
    height: row.creative.height,
    mimeType: row.creative.mimeType,
    afterCategorySlug: row.campaign.afterCategorySlug,
  }
}

export async function getPublicAds() {
  const key = publicCacheKey('/api/public/ads')
  const cached = await cacheGet<{ slots: Record<string, PublicAd | PublicAd[] | null>; generatedAt: string }>(
    key,
  )
  if (cached) return cached

  const rows = await servableCampaigns()
  const bySlot = new Map<string, PublicAd[]>()
  for (const row of rows) {
    const list = bySlot.get(row.slot.slug) ?? []
    list.push(toPublicAd(row))
    bySlot.set(row.slot.slug, list)
  }
  const payload = {
    generatedAt: new Date().toISOString(),
    slots: {
      home_top: bySlot.get('home_top')?.[0] ?? null,
      header_banner: bySlot.get('header_banner')?.[0] ?? null,
      home_sidebar: bySlot.get('home_sidebar')?.[0] ?? null,
      home_infeed: pickUniqueInfeedAds(bySlot.get('home_infeed') ?? []),
    },
  }
  await cacheSet(key, payload, PUBLIC_ADS_TTL)
  return payload
}

export async function resolvePublicCreative(campaignId: string) {
  if (!isUuid(campaignId)) throw notFound('Criativo não encontrado.')
  const [row] = await db
    .select({ campaign: adCampaigns, creative: adCreatives })
    .from(adCampaigns)
    .innerJoin(
      adCreatives,
      and(eq(adCreatives.campaignId, adCampaigns.id), eq(adCreatives.isCurrent, true)),
    )
    .where(eq(adCampaigns.id, campaignId))
    .limit(1)
  if (!row || !isServable(row.campaign)) throw notFound('Criativo não encontrado.')
  const root = resolve(env.mediaRoot)
  const full = resolve(root, row.creative.storageKey)
  if (full !== root && !full.startsWith(root + sep)) throw notFound('Criativo não encontrado.')
  return {
    path: full,
    mimeType: row.creative.mimeType,
  }
}

export async function getServableCampaign(campaignId: string) {
  const [row] = await db
    .select({ campaign: adCampaigns, slot: adSlots })
    .from(adCampaigns)
    .innerJoin(adSlots, eq(adCampaigns.slotId, adSlots.id))
    .where(eq(adCampaigns.id, campaignId))
    .limit(1)
  if (!row || !row.slot.isActive || !isServable(row.campaign)) return null
  if (!normalizeDestinationUrl(row.campaign.destinationUrl)) return null
  return row
}

export function hashAdSession(sessionId: string, ip?: string | null) {
  return createHash('sha256')
    .update(`${env.SESSION_SECRET}|ad|${luandaDay()}|${ip ?? ''}|${sessionId}`)
    .digest('hex')
}

function rangeDays(from?: string, to?: string) {
  const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : luandaDay()
  const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : shiftDay(end, -6)
  if (start > end) throw badRequest('INVALID_RANGE', 'O período indicado é inválido.')
  return { from: start, to: end }
}

function eachDay(from: string, to: string) {
  const days: string[] = []
  let cursor = from
  while (cursor <= to) {
    days.push(cursor)
    cursor = shiftDay(cursor, 1)
    if (days.length > 366) break
  }
  return days
}

export async function getAdsDashboard(input: { from?: string; to?: string; range?: string }) {
  let from = input.from
  let to = input.to
  if (input.range === 'today') {
    from = luandaDay()
    to = luandaDay()
  } else if (input.range === '7d') {
    to = luandaDay()
    from = shiftDay(to, -6)
  } else if (input.range === '30d') {
    to = luandaDay()
    from = shiftDay(to, -29)
  }
  const period = rangeDays(from, to)
  const campaigns = await db.select().from(adCampaigns).where(isNull(adCampaigns.deletedAt))
  const slots = await listAdSlots()
  const counts = { total: campaigns.length, active: 0, paused: 0, scheduled: 0, expired: 0 }
  for (const campaign of campaigns) {
    const status = displayStatus(campaign)
    if (status === 'active') counts.active += 1
    else if (status === 'paused') counts.paused += 1
    else if (status === 'scheduled') counts.scheduled += 1
    else if (status === 'expired') counts.expired += 1
  }

  const stats = await db
    .select({
      impressions: sql<number>`coalesce(sum(${adStatsDaily.impressions}), 0)`,
      clicks: sql<number>`coalesce(sum(${adStatsDaily.clicks}), 0)`,
      viewableMs: sql<number>`coalesce(sum(${adStatsDaily.viewableMs}), 0)`,
    })
    .from(adStatsDaily)
    .where(and(gte(adStatsDaily.day, period.from), lte(adStatsDaily.day, period.to)))

  const dailyRows = await db
    .select({
      day: adStatsDaily.day,
      impressions: sql<number>`coalesce(sum(${adStatsDaily.impressions}), 0)`,
      clicks: sql<number>`coalesce(sum(${adStatsDaily.clicks}), 0)`,
      viewableMs: sql<number>`coalesce(sum(${adStatsDaily.viewableMs}), 0)`,
    })
    .from(adStatsDaily)
    .where(and(gte(adStatsDaily.day, period.from), lte(adStatsDaily.day, period.to)))
    .groupBy(adStatsDaily.day)

  const dailyMap = new Map(dailyRows.map((row) => [row.day, row]))
  const daily = eachDay(period.from, period.to).map((day) => ({
    day,
    impressions: Number(dailyMap.get(day)?.impressions ?? 0),
    clicks: Number(dailyMap.get(day)?.clicks ?? 0),
    viewableMs: Number(dailyMap.get(day)?.viewableMs ?? 0),
  }))

  const rankingRows = await db
    .select({
      campaignId: adStatsDaily.campaignId,
      impressions: sql<number>`coalesce(sum(${adStatsDaily.impressions}), 0)`,
      clicks: sql<number>`coalesce(sum(${adStatsDaily.clicks}), 0)`,
      viewableMs: sql<number>`coalesce(sum(${adStatsDaily.viewableMs}), 0)`,
    })
    .from(adStatsDaily)
    .where(and(gte(adStatsDaily.day, period.from), lte(adStatsDaily.day, period.to)))
    .groupBy(adStatsDaily.campaignId)

  const campaignMap = new Map(campaigns.map((item) => [item.id, item]))
  const ranking = rankingRows
    .map((row) => {
      const campaign = campaignMap.get(row.campaignId)
      if (!campaign) return null
      const impressions = Number(row.impressions)
      const clicks = Number(row.clicks)
      return {
        id: campaign.id,
        name: campaign.name,
        advertiser: campaign.advertiser,
        impressions,
        clicks,
        viewableMs: Number(row.viewableMs),
        ctr: clickThroughRate(clicks, impressions),
      }
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))

  const impressions = Number(stats[0]?.impressions ?? 0)
  const clicks = Number(stats[0]?.clicks ?? 0)
  return {
    period,
    totals: {
      campaigns: counts.total,
      active: counts.active,
      paused: counts.paused,
      scheduled: counts.scheduled,
      expired: counts.expired,
      impressions,
      clicks,
      ctr: clickThroughRate(clicks, impressions),
      viewableMs: Number(stats[0]?.viewableMs ?? 0),
      occupiedSlots: slots.filter((slot) => slot.occupied).length,
      availableSlots: slots.filter((slot) => !slot.occupied).length,
    },
    daily,
    topViewed: [...ranking].sort((a, b) => b.impressions - a.impressions).slice(0, 8),
    topClicked: [...ranking].sort((a, b) => b.clicks - a.clicks).slice(0, 8),
  }
}

export async function getCampaignStats(id: string, input: { from?: string; to?: string; range?: string }) {
  const campaign = await getAdCampaign(id, true)
  let from = input.from
  let to = input.to
  if (input.range === 'today') {
    from = luandaDay()
    to = luandaDay()
  } else if (input.range === '7d') {
    to = luandaDay()
    from = shiftDay(to, -6)
  } else if (input.range === '30d') {
    to = luandaDay()
    from = shiftDay(to, -29)
  }
  const period = rangeDays(from, to)
  const rows = await db
    .select()
    .from(adStatsDaily)
    .where(
      and(eq(adStatsDaily.campaignId, id), gte(adStatsDaily.day, period.from), lte(adStatsDaily.day, period.to)),
    )
  const impressions = rows.reduce((sum, row) => sum + row.impressions, 0)
  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0)
  const viewableMs = rows.reduce((sum, row) => sum + Number(row.viewableMs), 0)
  const byDay = new Map<string, { impressions: number; clicks: number; viewableMs: number }>()
  const bySlot = new Map<string, { slotId: string; impressions: number; clicks: number; viewableMs: number }>()
  for (const row of rows) {
    const day = byDay.get(row.day) ?? { impressions: 0, clicks: 0, viewableMs: 0 }
    day.impressions += row.impressions
    day.clicks += row.clicks
    day.viewableMs += Number(row.viewableMs)
    byDay.set(row.day, day)
    const slot = bySlot.get(row.slotId) ?? { slotId: row.slotId, impressions: 0, clicks: 0, viewableMs: 0 }
    slot.impressions += row.impressions
    slot.clicks += row.clicks
    slot.viewableMs += Number(row.viewableMs)
    bySlot.set(row.slotId, slot)
  }
  const slots = await db.select().from(adSlots)
  const slotNames = new Map(slots.map((slot) => [slot.id, slot.name]))
  return {
    campaign,
    period,
    totals: {
      impressions,
      clicks,
      ctr: clickThroughRate(clicks, impressions),
      viewableMs,
      averageViewableMs: impressions > 0 ? Math.round(viewableMs / impressions) : 0,
    },
    daily: eachDay(period.from, period.to).map((day) => ({
      day,
      impressions: byDay.get(day)?.impressions ?? 0,
      clicks: byDay.get(day)?.clicks ?? 0,
      viewableMs: byDay.get(day)?.viewableMs ?? 0,
    })),
    bySlot: [...bySlot.values()].map((item) => ({
      ...item,
      slotName: slotNames.get(item.slotId) ?? item.slotId,
      ctr: clickThroughRate(item.clicks, item.impressions),
    })),
  }
}

export async function listCampaignEvents(
  id: string,
  input: { type: 'impression' | 'click' | 'viewable'; page: number; pageSize: number },
) {
  await loadCampaign(id, true)
  const { adClicks, adImpressions, adVisibilityEvents } = await import('../db/schema/index.js')
  if (input.type === 'click') {
    const [totalRow] = await db.select({ total: count() }).from(adClicks).where(eq(adClicks.campaignId, id))
    const meta = paginateMeta(Number(totalRow.total), input.page, input.pageSize)
    const items = await db
      .select()
      .from(adClicks)
      .where(eq(adClicks.campaignId, id))
      .orderBy(desc(adClicks.createdAt))
      .limit(meta.pageSize)
      .offset((meta.page - 1) * meta.pageSize)
    return {
      items: items.map((item) => ({
        id: item.id,
        type: 'click' as const,
        slotId: item.slotId,
        sessionId: item.sessionHash.slice(0, 12),
        createdAt: item.createdAt.toISOString(),
      })),
      ...meta,
    }
  }
  if (input.type === 'impression') {
    const [totalRow] = await db
      .select({ total: count() })
      .from(adImpressions)
      .where(eq(adImpressions.campaignId, id))
    const meta = paginateMeta(Number(totalRow.total), input.page, input.pageSize)
    const items = await db
      .select()
      .from(adImpressions)
      .where(eq(adImpressions.campaignId, id))
      .orderBy(desc(adImpressions.createdAt))
      .limit(meta.pageSize)
      .offset((meta.page - 1) * meta.pageSize)
    return {
      items: items.map((item) => ({
        id: item.id,
        type: 'impression' as const,
        slotId: item.slotId,
        sessionId: item.sessionHash.slice(0, 12),
        createdAt: item.createdAt.toISOString(),
      })),
      ...meta,
    }
  }
  const [totalRow] = await db
    .select({ total: count() })
    .from(adVisibilityEvents)
    .where(eq(adVisibilityEvents.campaignId, id))
  const meta = paginateMeta(Number(totalRow.total), input.page, input.pageSize)
  const items = await db
    .select()
    .from(adVisibilityEvents)
    .where(eq(adVisibilityEvents.campaignId, id))
    .orderBy(desc(adVisibilityEvents.createdAt))
    .limit(meta.pageSize)
    .offset((meta.page - 1) * meta.pageSize)
  return {
    items: items.map((item) => ({
      id: item.id,
      type: 'viewable' as const,
      slotId: item.slotId,
      sessionId: item.sessionHash.slice(0, 12),
      visibleMs: item.visibleMs,
      createdAt: item.createdAt.toISOString(),
    })),
    ...meta,
  }
}
