import { eq, inArray } from 'drizzle-orm'
import { db } from '../db/index.js'
import { permissions, rolePermissions, roles, userPermissions, userRoles, users } from '../db/schema/index.js'
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import { hashPassword } from '../lib/password.js'
import { GRANTABLE_PERMISSIONS, isGrantablePermission, ROLE_SLUGS } from '../lib/permissions.js'
import { actorIsSuperadmin, rankOfRoles, ROLE_RANK } from '../lib/role-rank.js'
import { writeAuditLog } from './audit.js'
import { loadUserPermissions, revokeSessionsForUser, type AuthUser } from './auth.js'

export async function listUsers() {
  const rows = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    isActive: users.isActive,
    lastLoginAt: users.lastLoginAt,
    createdAt: users.createdAt,
  }).from(users)

  const result = []
  for (const row of rows) {
    const access = await loadUserPermissions(row.id)
    result.push({
      ...row,
      roles: access.roles,
      permissions: access.permissions,
      grantedPermissions: access.grantedPermissions,
    })
  }
  return result
}

function assertCanAssignRole(actor: AuthUser, roleSlug: string) {
  const targetRank = ROLE_RANK[roleSlug] ?? 0
  if (!targetRank) throw badRequest('INVALID_ROLE', 'Função inválida.')
  if (actorIsSuperadmin(actor.roles)) return
  if (targetRank >= rankOfRoles(actor.roles)) {
    throw forbidden('Não pode atribuir uma função igual ou superior à sua.')
  }
}

async function assertCanManageUser(actor: AuthUser, targetUserId: string) {
  const target = await loadUserPermissions(targetUserId)
  if (target.roles.includes(ROLE_SLUGS.SUPERADMIN) && !actorIsSuperadmin(actor.roles)) {
    throw forbidden('Só um superadministrador pode alterar outra conta de superadministrador.')
  }
  if (!actorIsSuperadmin(actor.roles) && rankOfRoles(target.roles) >= rankOfRoles(actor.roles) && targetUserId !== actor.id) {
    throw forbidden('Não pode alterar uma conta com função igual ou superior à sua.')
  }
}

export async function createUser(
  input: {
    email: string
    name: string
    password: string
    roleSlug: string
  },
  actor: AuthUser,
) {
  const email = input.email.trim().toLowerCase()
  if (!email || !input.name.trim() || input.password.length < 12) {
    throw badRequest('INVALID_USER', 'Dados de utilizador inválidos.')
  }
  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  if (existing) throw conflict('USER_EXISTS', 'Já existe um utilizador com este e-mail.')

  const [role] = await db.select().from(roles).where(eq(roles.slug, input.roleSlug)).limit(1)
  if (!role) throw badRequest('INVALID_ROLE', 'Função inválida.')
  assertCanAssignRole(actor, input.roleSlug)

  const id = newId()
  await db.insert(users).values({
    id,
    email,
    name: input.name.trim(),
    passwordHash: await hashPassword(input.password),
    isActive: true,
  })
  await db.insert(userRoles).values({ userId: id, roleId: role.id })
  await writeAuditLog({
    actorUserId: actor.id,
    action: 'user.create',
    entityType: 'user',
    entityId: id,
  })
  const [created] = await listUsers().then((all) => all.filter((u) => u.id === id))
  return created
}

export async function updateUser(
  id: string,
  input: {
    name?: string
    isActive?: boolean
    roleSlug?: string
    password?: string
    grantedPermissions?: string[]
  },
  actor: AuthUser,
) {
  const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1)
  if (!existing) throw notFound('Utilizador não encontrado.')
  if (input.isActive === false && id === actor.id) {
    throw badRequest('SELF_DEACTIVATE', 'Não pode desactivar a sua própria conta.')
  }
  if (input.roleSlug && id === actor.id) {
    throw badRequest('SELF_ROLE', 'Não pode alterar a sua própria função.')
  }
  await assertCanManageUser(actor, id)

  let privilegeChanged = false

  await db
    .update(users)
    .set({
      name: input.name?.trim() ?? existing.name,
      isActive: input.isActive ?? existing.isActive,
      ...(input.password
        ? { passwordHash: await hashPassword(input.password) }
        : {}),
    })
    .where(eq(users.id, id))

  if (input.password) privilegeChanged = true
  if (input.isActive === false) privilegeChanged = true

  if (input.roleSlug) {
    const [role] = await db.select().from(roles).where(eq(roles.slug, input.roleSlug)).limit(1)
    if (!role) throw badRequest('INVALID_ROLE', 'Função inválida.')
    assertCanAssignRole(actor, input.roleSlug)
    await db.delete(userRoles).where(eq(userRoles.userId, id))
    await db.insert(userRoles).values({ userId: id, roleId: role.id })
    if (input.grantedPermissions === undefined) {
      await db.delete(userPermissions).where(eq(userPermissions.userId, id))
    }
    privilegeChanged = true
  }

  if (input.grantedPermissions !== undefined) {
    const unique = [...new Set(input.grantedPermissions)]
    for (const slug of unique) {
      if (!isGrantablePermission(slug)) {
        throw badRequest('INVALID_PERMISSION', 'Privilégio inválido.')
      }
    }
    const permissionRows = unique.length
      ? await db.select({ id: permissions.id, slug: permissions.slug }).from(permissions).where(inArray(permissions.slug, unique))
      : []
    if (permissionRows.length !== unique.length) {
      throw badRequest('INVALID_PERMISSION', 'Um dos privilégios ainda não está disponível.')
    }
    await db.transaction(async (tx) => {
      await tx.delete(userPermissions).where(eq(userPermissions.userId, id))
      if (permissionRows.length) {
        await tx.insert(userPermissions).values(
          permissionRows.map((permission) => ({ userId: id, permissionId: permission.id })),
        )
      }
    })
    privilegeChanged = true
  }

  if (privilegeChanged) await revokeSessionsForUser(id)

  await writeAuditLog({
    actorUserId: actor.id,
    action: 'user.update',
    entityType: 'user',
    entityId: id,
    meta:
      input.grantedPermissions !== undefined
        ? { grantedPermissions: [...new Set(input.grantedPermissions)] }
        : undefined,
  })

  return (await listUsers()).find((u) => u.id === id)
}

export async function listRoles() {
  const roleRows = await db.select().from(roles)
  const links = await db
    .select({ roleId: rolePermissions.roleId, slug: permissions.slug })
    .from(rolePermissions)
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
  return roleRows.map((role) => ({
    ...role,
    permissions: links.filter((link) => link.roleId === role.id).map((link) => link.slug),
  }))
}

export function listGrantablePermissions() {
  return GRANTABLE_PERMISSIONS
}
