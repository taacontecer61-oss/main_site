import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { PERMISSIONS } from '../../lib/permissions.js'
import {
  OPINION_STATUSES,
  deleteOpinion,
  getOpinion,
  listOpinions,
  opinionsUnreadCount,
  updateOpinionStatus,
} from '../../services/opinions.js'

const listQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(20),
  q: z.string().max(100).optional(),
  status: z.enum(OPINION_STATUSES).optional(),
})

const statusBody = z.object({
  status: z.enum(OPINION_STATUSES),
})

export const adminOpinionsRoutes: FastifyPluginAsync = async (app) => {
  const read = {
    preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.OPINIONS_READ)],
  }
  const manage = {
    preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.OPINIONS_MANAGE)],
  }

  app.get('/api/admin/opinions', read, async (request) => {
    const query = listQuery.parse(request.query)
    return listOpinions(request.user!, {
      page: query.page,
      pageSize: query.pageSize,
      q: query.q,
      status: query.status,
    })
  })

  app.get('/api/admin/opinions/unread-count', read, async (request) => ({
    unread: await opinionsUnreadCount(request.user!),
  }))

  app.get('/api/admin/opinions/:id', read, async (request) => {
    const { id } = request.params as { id: string }
    return getOpinion(request.user!, id)
  })

  app.patch('/api/admin/opinions/:id', manage, async (request) => {
    const { id } = request.params as { id: string }
    const body = statusBody.parse(request.body)
    return updateOpinionStatus(request.user!, id, body.status)
  })

  app.delete('/api/admin/opinions/:id', manage, async (request) => {
    const { id } = request.params as { id: string }
    return deleteOpinion(request.user!, id)
  })
}
