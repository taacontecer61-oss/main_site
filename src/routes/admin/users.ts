import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { PERMISSIONS } from '../../lib/permissions.js'
import { forbidden } from '../../lib/errors.js'
import { listEligibleAuthors } from '../../services/authorship.js'
import { createUser, listGrantablePermissions, listRoles, listUsers, updateUser } from '../../services/users.js'

export const adminUsersRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/api/admin/editorial-users',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.user!
      const allowed =
        user.permissions.includes(PERMISSIONS.ARTICLES_READ) ||
        user.permissions.includes(PERMISSIONS.ARTICLES_CREATE)
      if (!allowed) throw forbidden()
      return listEligibleAuthors(PERMISSIONS.ARTICLES_CREATE)
    },
  )

  app.get(
    '/api/admin/users',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.USERS_MANAGE)],
    },
    async () => listUsers(),
  )

  app.get(
    '/api/admin/permissions',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.USERS_MANAGE)],
    },
    async () => listGrantablePermissions(),
  )

  app.get(
    '/api/admin/roles',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.USERS_MANAGE)],
    },
    async () => listRoles(),
  )

  app.post(
    '/api/admin/users',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.USERS_MANAGE)],
    },
    async (request, reply) => {
      const body = z
        .object({
          email: z.email(),
          name: z.string().trim().min(2).max(160),
          password: z.string().min(12).max(200),
          roleSlug: z.string().min(2).max(64),
        })
        .parse(request.body)
      const user = await createUser(body, request.user!)
      return reply.code(201).send(user)
    },
  )

  app.patch(
    '/api/admin/users/:id',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.USERS_MANAGE)],
    },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
      const body = z
        .object({
          name: z.string().trim().min(2).max(160).optional(),
          isActive: z.boolean().optional(),
          roleSlug: z.string().min(2).max(64).optional(),
          password: z.string().min(12).max(200).optional(),
          grantedPermissions: z.array(z.string().min(2).max(96)).max(40).optional(),
        })
        .parse(request.body)
      return updateUser(id, body, request.user!)
    },
  )
}
