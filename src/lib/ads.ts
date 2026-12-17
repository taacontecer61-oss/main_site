export const AD_SLOT_SLUGS = ['home_top', 'header_banner', 'home_sidebar', 'home_infeed'] as const
export type AdSlotSlug = (typeof AD_SLOT_SLUGS)[number]

export const AD_ADMIN_STATUSES = ['active', 'paused'] as const
export type AdAdminStatus = (typeof AD_ADMIN_STATUSES)[number]

export const AD_DISPLAY_STATUSES = ['active', 'paused', 'scheduled', 'expired', 'deleted'] as const
export type AdDisplayStatus = (typeof AD_DISPLAY_STATUSES)[number]

export const AD_EVENT_TYPES = ['impression', 'click', 'viewable'] as const
export type AdEventType = (typeof AD_EVENT_TYPES)[number]

export const AD_SLOT_SEED: Array<{
  id: string
  slug: AdSlotSlug
  name: string
  location: string
  recommendedWidth: number
  recommendedHeight: number
  sortOrder: number
}> = [
  {
    id: 'a0d00001-0000-4000-8000-000000000001',
    slug: 'home_top',
    name: 'Publicidade superior',
    location: 'Homepage, antes do conteúdo principal',
    recommendedWidth: 970,
    recommendedHeight: 250,
    sortOrder: 1,
  },
  {
    id: 'a0d00001-0000-4000-8000-000000000002',
    slug: 'header_banner',
    name: 'Banner superior',
    location: 'Cabeçalho do portal, junto ao logótipo',
    recommendedWidth: 970,
    recommendedHeight: 90,
    sortOrder: 2,
  },
  {
    id: 'a0d00001-0000-4000-8000-000000000003',
    slug: 'home_sidebar',
    name: 'Publicidade lateral',
    location: 'Homepage, coluna lateral junto às categorias',
    recommendedWidth: 300,
    recommendedHeight: 250,
    sortOrder: 3,
  },
  {
    id: 'a0d00001-0000-4000-8000-000000000004',
    slug: 'home_infeed',
    name: 'Publicidade entre categorias',
    location: 'Homepage, uma peça distinta depois de cada categoria escolhida',
    recommendedWidth: 970,
    recommendedHeight: 250,
    sortOrder: 4,
  },
]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const BOT_UA =
  /bot|crawl|spider|slurp|headless|phantom|preview|facebookexternalhit|pingdom|monitor|scrapy|wget|curl|python-requests|httpclient|go-http-client/i

export function isUuid(value: string) {
  return UUID.test(value)
}

export function isBotUserAgent(userAgent: string | undefined) {
  if (!userAgent || userAgent.trim().length < 8) return true
  return BOT_UA.test(userAgent)
}

/** Aceita http(s) absoluto ou caminho interno. Rejeita javascript:, data: e esquemas perigosos. */
export function normalizeDestinationUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value || value.length > 1000) return null
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    if (/[\s<>"]/.test(value)) return null
    return value
  }
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  return parsed.toString()
}

export function displayStatus(input: {
  status: string
  startsAt: Date
  endsAt: Date
  deletedAt?: Date | null
  now?: Date
}): AdDisplayStatus {
  if (input.deletedAt) return 'deleted'
  if (input.status === 'paused') return 'paused'
  const now = input.now ?? new Date()
  if (input.startsAt.getTime() > now.getTime()) return 'scheduled'
  if (input.endsAt.getTime() < now.getTime()) return 'expired'
  return 'active'
}

export function isServable(input: {
  status: string
  startsAt: Date
  endsAt: Date
  deletedAt?: Date | null
  now?: Date
}) {
  return displayStatus(input) === 'active'
}

export function clickThroughRate(clicks: number, impressions: number) {
  if (impressions <= 0) return 0
  return Math.round((clicks / impressions) * 10000) / 100
}

export function dimensionsMismatch(
  width: number,
  height: number,
  recommendedWidth: number,
  recommendedHeight: number,
  tolerance = 0.12,
) {
  if (recommendedWidth <= 0 || recommendedHeight <= 0) return false
  const widthDelta = Math.abs(width - recommendedWidth) / recommendedWidth
  const heightDelta = Math.abs(height - recommendedHeight) / recommendedHeight
  const ratio = width / height
  const recommendedRatio = recommendedWidth / recommendedHeight
  const ratioDelta = Math.abs(ratio - recommendedRatio) / recommendedRatio
  return widthDelta > tolerance || heightDelta > tolerance || ratioDelta > 0.08
}

export const MAX_VIEWABLE_DELTA_MS = 20_000
export const MAX_VIEWABLE_PER_VIEW_MS = 10 * 60_000
export const MIN_IMPRESSION_VISIBLE_MS = 1000

export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime()
}

/** Angola primeiro, alinhado com a ordem editorial da homepage. */
export function orderAdCategories<T extends { slug: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.slug === 'angola' && b.slug !== 'angola') return -1
    if (b.slug === 'angola' && a.slug !== 'angola') return 1
    return 0
  })
}

/** Uma campanha e uma categoria no máximo, pela ordem de prioridade já aplicada. */
export function pickUniqueInfeedAds<T extends { id: string; afterCategorySlug?: string | null }>(items: T[]): T[] {
  const usedCategories = new Set<string>()
  const usedIds = new Set<string>()
  const picked: T[] = []
  for (const item of items) {
    const slug = item.afterCategorySlug?.trim()
    if (!slug || usedCategories.has(slug) || usedIds.has(item.id)) continue
    usedCategories.add(slug)
    usedIds.add(item.id)
    picked.push(item)
  }
  return picked
}
