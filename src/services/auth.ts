import { and, count, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { env } from '../config.js'
import { db } from '../db/index.js'
import {
  loginAttempts,
  passwordResets,
  permissions,
  rolePermissions,
  roles,
  sessions,
  userPermissions,
  userRoles,
  users,
} from '../db/schema/index.js'
import {
  badRequest,
  forbidden,
  tooManyRequests,
  unauthorized,
} from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import type { PermissionSlug } from '../lib/permissions.js'
import { hashPassword, verifyPassword } from '../lib/password.js'
import { createSessionToken, hashToken } from '../lib/tokens.js'
import { sendPasswordResetEmail } from '../lib/mail.js'
import { writeAuditLog } from './audit.js'

const MAX_FAILED_ATTEMPTS = 8
const MAX_FAILED_ATTEMPTS_IP = 20
const ATTEMPT_WINDOW_MINUTES = 15

let dummyPasswordHash: Promise<string> | null = null

function dummyHash() {
  dummyPasswordHash ??= hashPassword('invalid-placeholder-password')
  return dummyPasswordHash
}

export type AuthUser = {
  id: string
  email: string
  name: string
  roles: string[]
  permissions: PermissionSlug[]
}

async function countRecentFailures(email: string): Promise<number> {
  const windowStart = new Date(Date.now() - ATTEMPT_WINDOW_MINUTES * 60_000)
  const [row] = await db
    .select({ total: count() })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.email, email.toLowerCase()),
        eq(loginAttempts.succeeded, false),
        gt(loginAttempts.createdAt, windowStart),
      ),
    )
  return Number(row?.total ?? 0)
}

async function countRecentFailuresByIp(ip: string): Promise<number> {
  const windowStart = new Date(Date.now() - ATTEMPT_WINDOW_MINUTES * 60_000)
  const [row] = await db
    .select({ total: count() })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.ip, ip),
        eq(loginAttempts.succeeded, false),
        gt(loginAttempts.createdAt, windowStart),
      ),
    )
  return Number(row?.total ?? 0)
}

async function recordAttempt(input: {
  email: string
  ip?: string | null
  succeeded: boolean
}) {
  await db.insert(loginAttempts).values({
    email: input.email.toLowerCase(),
    ip: input.ip ?? null,
    succeeded: input.succeeded,
  })
}

export async function loadUserPermissions(userId: string): Promise<{
  roles: string[]
  permissions: PermissionSlug[]
  grantedPermissions: PermissionSlug[]
}> {
  const rows = await db
    .select({
      roleSlug: roles.slug,
      permissionSlug: permissions.slug,
    })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .leftJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(userRoles.userId, userId))

  const grants = await db
    .select({ permissionSlug: permissions.slug })
    .from(userPermissions)
    .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
    .where(eq(userPermissions.userId, userId))

  const roleSet = new Set<string>()
  const permissionSet = new Set<PermissionSlug>()
  for (const row of rows) {
    roleSet.add(row.roleSlug)
    if (row.permissionSlug) {
      permissionSet.add(row.permissionSlug as PermissionSlug)
    }
  }
  const grantedPermissions: PermissionSlug[] = []
  for (const grant of grants) {
    if (!grant.permissionSlug) continue
    const slug = grant.permissionSlug as PermissionSlug
    permissionSet.add(slug)
    grantedPermissions.push(slug)
  }
  return {
    roles: [...roleSet],
    permissions: [...permissionSet],
    grantedPermissions,
  }
}

export async function login(input: {
  email: string
  password: string
  ip?: string | null
  userAgent?: string | null
}): Promise<{ token: string; user: AuthUser; expiresAt: Date }> {
  const email = input.email.trim().toLowerCase()
  if (!email || !input.password) {
    throw badRequest('INVALID_CREDENTIALS', 'E-mail e palavra-passe são obrigatórios.')
  }

  const failures = await countRecentFailures(email)
  const ipFailures = input.ip ? await countRecentFailuresByIp(input.ip) : 0
  if (failures >= MAX_FAILED_ATTEMPTS || ipFailures >= MAX_FAILED_ATTEMPTS_IP) {
    await writeAuditLog({
      action: 'auth.login_locked',
      entityType: 'user',
      meta: { email },
      ip: input.ip,
    })
    throw tooManyRequests(
      'Demasiadas tentativas falhadas. Aguarde alguns minutos e tente novamente.',
    )
  }

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)

  const passwordOk = await verifyPassword(user?.passwordHash ?? (await dummyHash()), input.password)

  if (!user || !passwordOk) {
    await recordAttempt({ email, ip: input.ip, succeeded: false })
    await writeAuditLog({
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: user?.id,
      meta: { email },
      ip: input.ip,
    })
    throw unauthorized('Credenciais inválidas.')
  }

  if (!user.isActive) {
    await recordAttempt({ email, ip: input.ip, succeeded: false })
    throw forbidden('Esta conta está desactivada.')
  }

  await recordAttempt({ email, ip: input.ip, succeeded: true })

  const token = createSessionToken()
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60_000)
  const sessionId = newId()

  await db.insert(sessions).values({
    id: sessionId,
    userId: user.id,
    tokenHash,
    expiresAt,
    ip: input.ip ?? null,
    userAgent: input.userAgent?.slice(0, 255) ?? null,
  })

  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(eq(users.id, user.id))

  const access = await loadUserPermissions(user.id)
  await writeAuditLog({
    actorUserId: user.id,
    action: 'auth.login',
    entityType: 'user',
    entityId: user.id,
    ip: input.ip,
  })

  return {
    token,
    expiresAt,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      roles: access.roles,
      permissions: access.permissions,
    },
  }
}

export async function logout(token: string | undefined, ip?: string | null) {
  if (!token) return
  const tokenHash = hashToken(token)
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1)
  if (!session || session.revokedAt) return

  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.id, session.id))

  await writeAuditLog({
    actorUserId: session.userId,
    action: 'auth.logout',
    entityType: 'session',
    entityId: session.id,
    ip,
  })
}

export async function resolveSession(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null
  const tokenHash = hashToken(token)
  const [row] = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      revokedAt: sessions.revokedAt,
      userId: users.id,
      email: users.email,
      name: users.name,
      isActive: users.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
    .limit(1)

  if (!row) return null
  if (!row.isActive) return null
  if (row.expiresAt.getTime() <= Date.now()) {
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, row.sessionId))
    return null
  }

  const access = await loadUserPermissions(row.userId)
  return {
    id: row.userId,
    email: row.email,
    name: row.name,
    roles: access.roles,
    permissions: access.permissions,
  }
}

export async function ensurePasswordHash(password: string) {
  return hashPassword(password)
}

/** Limpeza ocasional de sessões expiradas. */
export async function revokeSessionsForUser(userId: string) {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
}

export async function purgeExpiredSessions() {
  await db
    .update(sessions)
    .set({ revokedAt: sql`COALESCE(${sessions.revokedAt}, CURRENT_TIMESTAMP(3))` })
    .where(and(isNull(sessions.revokedAt), sql`${sessions.expiresAt} <= UTC_TIMESTAMP(3)`))
}

export async function recentLoginFailures(limit = 10) {
  return db
    .select({
      email: loginAttempts.email,
      ip: loginAttempts.ip,
      succeeded: loginAttempts.succeeded,
      createdAt: loginAttempts.createdAt,
    })
    .from(loginAttempts)
    .orderBy(desc(loginAttempts.createdAt))
    .limit(limit)
}

const RESET_TTL_MS = 30 * 60_000

/** Resposta idêntica exista ou não a conta, para não revelar e-mails registados. */
export async function requestPasswordReset(email: string) {
  const normalized = email.trim().toLowerCase()
  const [user] = await db
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1)

  if (!user?.isActive) return { ok: true as const }

  await db
    .update(passwordResets)
    .set({ usedAt: new Date() })
    .where(and(eq(passwordResets.userId, user.id), isNull(passwordResets.usedAt)))

  const token = createSessionToken()
  await db.insert(passwordResets).values({
    id: newId(),
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + RESET_TTL_MS),
  })
  await sendPasswordResetEmail(normalized, token).catch(() => false)
  return { ok: true as const }
}

export async function confirmPasswordReset(token: string, password: string) {
  if (password.length < 12 || password.length > 200) {
    throw badRequest('WEAK_PASSWORD', 'A palavra-passe deve ter entre 12 e 200 caracteres.')
  }
  const tokenHash = hashToken(token)
  const now = new Date()
  const [row] = await db
    .select()
    .from(passwordResets)
    .where(eq(passwordResets.tokenHash, tokenHash))
    .limit(1)
  if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime()) {
    throw badRequest('INVALID_RESET', 'A ligação de recuperação é inválida ou expirou.')
  }

  const [claimed] = await db
    .update(passwordResets)
    .set({ usedAt: now })
    .where(
      and(
        eq(passwordResets.id, row.id),
        isNull(passwordResets.usedAt),
        gt(passwordResets.expiresAt, now),
      ),
    )
  if (claimed.affectedRows === 0) {
    throw badRequest('INVALID_RESET', 'A ligação de recuperação é inválida ou expirou.')
  }

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(password) })
    .where(eq(users.id, row.userId))
  await db
    .update(passwordResets)
    .set({ usedAt: now })
    .where(and(eq(passwordResets.userId, row.userId), isNull(passwordResets.usedAt)))
  await revokeSessionsForUser(row.userId)
  await writeAuditLog({
    actorUserId: row.userId,
    action: 'auth.password_reset',
    entityType: 'user',
    entityId: row.userId,
  })
  return { ok: true as const }
}
