import { and, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { permissions, rolePermissions, roles } from '../db/schema/index.js'
import { newId } from '../lib/ids.js'
import {
  PERMISSION_DESCRIPTIONS,
  ROLE_PERMISSION_MAP,
  ROLE_SLUGS,
} from '../lib/permissions.js'

/** Garante permissões e ligações a funções após deploys (idempotente). */
export async function ensureRbacSynced() {
  const permissionIds = new Map<string, string>()

  for (const [slug, description] of Object.entries(PERMISSION_DESCRIPTIONS)) {
    const [existing] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.slug, slug))
      .limit(1)
    if (existing) {
      permissionIds.set(slug, existing.id)
      if (existing.description !== description) {
        await db.update(permissions).set({ description }).where(eq(permissions.id, existing.id))
      }
      continue
    }
    const id = newId()
    await db.insert(permissions).values({ id, slug, description })
    permissionIds.set(slug, id)
  }

  for (const roleSlug of Object.values(ROLE_SLUGS)) {
    const [role] = await db.select().from(roles).where(eq(roles.slug, roleSlug)).limit(1)
    if (!role) continue
    for (const permissionSlug of ROLE_PERMISSION_MAP[roleSlug] ?? []) {
      const permissionId = permissionIds.get(permissionSlug)
      if (!permissionId) continue
      const [already] = await db
        .select()
        .from(rolePermissions)
        .where(
          and(
            eq(rolePermissions.roleId, role.id),
            eq(rolePermissions.permissionId, permissionId),
          ),
        )
        .limit(1)
      if (already) continue
      await db.insert(rolePermissions).values({
        roleId: role.id,
        permissionId,
      })
    }
  }
}
