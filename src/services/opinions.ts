import { and, count, desc, eq, like, or } from 'drizzle-orm'
import { db } from '../db/index.js'
import { opinions } from '../db/schema/index.js'
import { badRequest, notFound } from '../lib/errors.js'
import { requireAll, requireAny } from '../lib/guards.js'
import { newId } from '../lib/ids.js'
import { paginateMeta } from '../lib/pagination.js'
import { PERMISSIONS } from '../lib/permissions.js'
import type { AuthUser } from './auth.js'
import { notifyUsersWithPermissionSafe } from './notifications.js'

export const OPINION_STATUSES = ['new', 'read', 'archived'] as const
export type OpinionStatus = (typeof OPINION_STATUSES)[number]

function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}

function requireRead(user: AuthUser) {
  requireAny(user, PERMISSIONS.OPINIONS_READ, PERMISSIONS.OPINIONS_MANAGE)
}

function requireManage(user: AuthUser) {
  requireAll(user, PERMISSIONS.OPINIONS_MANAGE)
}

const opinionColumns = {
  id: opinions.id,
  name: opinions.name,
  email: opinions.email,
  subject: opinions.subject,
  body: opinions.body,
  status: opinions.status,
  createdAt: opinions.createdAt,
  updatedAt: opinions.updatedAt,
}

export type OpinionInput = {
  name: string
  email: string
  subject: string
  body: string
}

export async function createOpinion(input: OpinionInput) {
  const id = newId()
  await db.insert(opinions).values({
    id,
    name: input.name,
    email: input.email,
    subject: input.subject,
    body: input.body,
    status: 'new',
  })

  await notifyUsersWithPermissionSafe({
    permission: PERMISSIONS.OPINIONS_READ,
    type: 'opinion.received',
    title: 'Nova opinião do público',
    body: `${input.name}: ${input.subject}`.slice(0, 500),
    entityType: 'opinion',
    entityId: id,
    severity: 'info',
    dedupeKey: `opinion:${id}`,
  })

  return { id }
}

export async function listOpinions(
  user: AuthUser,
  input: { page: number; pageSize: number; q?: string; status?: OpinionStatus },
) {
  requireRead(user)
  const filters = []
  if (input.status) filters.push(eq(opinions.status, input.status))
  if (input.q?.trim()) {
    const pattern = likePattern(input.q.trim())
    filters.push(
      or(
        like(opinions.name, pattern),
        like(opinions.email, pattern),
        like(opinions.subject, pattern),
        like(opinions.body, pattern),
      )!,
    )
  }
  const where = filters.length ? and(...filters) : undefined

  const [totalRow] = await db.select({ total: count() }).from(opinions).where(where)
  const meta = paginateMeta(Number(totalRow.total), input.page, input.pageSize)
  const items = await db
    .select(opinionColumns)
    .from(opinions)
    .where(where)
    .orderBy(desc(opinions.createdAt))
    .limit(meta.pageSize)
    .offset((meta.page - 1) * meta.pageSize)

  return { items, ...meta }
}

export async function getOpinion(user: AuthUser, id: string) {
  requireRead(user)
  const [row] = await db
    .select(opinionColumns)
    .from(opinions)
    .where(eq(opinions.id, id))
    .limit(1)
  if (!row) throw notFound('Opinião não encontrada.')
  return row
}

export async function updateOpinionStatus(user: AuthUser, id: string, status: OpinionStatus) {
  requireManage(user)
  if (!OPINION_STATUSES.includes(status)) {
    throw badRequest('INVALID_STATUS', 'Estado de opinião inválido.')
  }
  const existing = await getOpinion(user, id)
  if (existing.status === status) return existing
  await db.update(opinions).set({ status }).where(eq(opinions.id, id))
  return getOpinion(user, id)
}

export async function deleteOpinion(user: AuthUser, id: string) {
  requireManage(user)
  await getOpinion(user, id)
  await db.delete(opinions).where(eq(opinions.id, id))
  return { ok: true as const }
}

export async function opinionsUnreadCount(user: AuthUser) {
  requireRead(user)
  const [row] = await db
    .select({ total: count() })
    .from(opinions)
    .where(eq(opinions.status, 'new'))
  return Number(row.total)
}
