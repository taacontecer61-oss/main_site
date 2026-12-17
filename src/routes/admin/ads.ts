import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { AD_DISPLAY_STATUSES } from '../../lib/ads.js'
import { PERMISSIONS } from '../../lib/permissions.js'
import { badRequest } from '../../lib/errors.js'
import {
  createAdCampaign,
  deleteAdCampaign,
  getAdCampaign,
  getAdsDashboard,
  getCampaignStats,
  listAdCampaigns,
  listAdSlots,
  listCampaignEvents,
  replaceAdCreative,
  setAdCampaignStatus,
  updateAdCampaign,
  updateAdSlot,
  type CampaignInput,
} from '../../services/ads.js'

const listQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(20),
  q: z.string().max(100).optional(),
  status: z.enum(['all', ...AD_DISPLAY_STATUSES]).optional(),
  slotId: z.string().uuid().optional(),
  includeDeleted: z.enum(['true', 'false', '1', '0']).optional(),
})

const campaignFields = z.object({
  name: z.string().min(2).max(160),
  advertiser: z.string().min(2).max(160),
  slotId: z.string().uuid(),
  destinationUrl: z.string().min(1).max(1000),
  altText: z.string().max(255).default(''),
  openInNewTab: z.boolean().default(true),
  status: z.enum(['active', 'paused']).default('paused'),
  priority: z.coerce.number().int().min(0).max(1000).default(0),
  afterCategorySlug: z.string().max(64).nullable().optional(),
  startsAt: z.string().min(8),
  endsAt: z.string().min(8),
})

const patchBody = campaignFields.partial()

const slotBody = z.object({
  recommendedWidth: z.coerce.number().int().optional(),
  recommendedHeight: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
})

const statsQuery = z.object({
  range: z.enum(['today', '7d', '30d']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
})

function fieldValue(fields: Record<string, { value?: string } | undefined>, key: string) {
  return fields[key]?.value
}

function parseMultipartCampaign(fields: Record<string, { value?: string } | undefined>): CampaignInput {
  const open = fieldValue(fields, 'openInNewTab')
  return campaignFields.parse({
    name: fieldValue(fields, 'name'),
    advertiser: fieldValue(fields, 'advertiser'),
    slotId: fieldValue(fields, 'slotId'),
    destinationUrl: fieldValue(fields, 'destinationUrl'),
    altText: fieldValue(fields, 'altText') ?? '',
    openInNewTab: open === 'true' || open === '1' || open === 'on',
    status: fieldValue(fields, 'status') === 'active' ? 'active' : 'paused',
    priority: fieldValue(fields, 'priority') ?? '0',
    afterCategorySlug: fieldValue(fields, 'afterCategorySlug') || null,
    startsAt: fieldValue(fields, 'startsAt'),
    endsAt: fieldValue(fields, 'endsAt'),
  })
}

export const adminAdsRoutes: FastifyPluginAsync = async (app) => {
  const read = { preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.ADS_READ)] }
  const manage = { preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.ADS_MANAGE)] }

  app.get('/api/admin/ads/dashboard', read, async (request) => getAdsDashboard(statsQuery.parse(request.query)))

  app.get('/api/admin/ads/slots', read, async () => listAdSlots())

  app.patch('/api/admin/ads/slots/:id', manage, async (request) => {
    const { id } = request.params as { id: string }
    return updateAdSlot(id, slotBody.parse(request.body), request.user!)
  })

  app.get('/api/admin/ads/campaigns', read, async (request) => {
    const query = listQuery.parse(request.query)
    return listAdCampaigns({
      page: query.page,
      pageSize: query.pageSize,
      q: query.q,
      status: query.status,
      slotId: query.slotId,
      includeDeleted: query.includeDeleted === 'true' || query.includeDeleted === '1' || query.status === 'deleted',
    })
  })

  app.post('/api/admin/ads/campaigns', manage, async (request, reply) => {
    const file = await request.file()
    if (!file) throw badRequest('FILE_REQUIRED', 'Envie a imagem da campanha.')
    const fields = file.fields as Record<string, { value?: string } | undefined>
    const created = await createAdCampaign(parseMultipartCampaign(fields), file, request.user!)
    return reply.code(201).send(created)
  })

  app.get('/api/admin/ads/campaigns/:id', read, async (request) => {
    const { id } = request.params as { id: string }
    return getAdCampaign(id, true)
  })

  app.patch('/api/admin/ads/campaigns/:id', manage, async (request) => {
    const { id } = request.params as { id: string }
    return updateAdCampaign(id, patchBody.parse(request.body), request.user!)
  })

  app.post('/api/admin/ads/campaigns/:id/image', manage, async (request) => {
    const { id } = request.params as { id: string }
    const file = await request.file()
    if (!file) throw badRequest('FILE_REQUIRED', 'Envie a nova imagem da campanha.')
    return replaceAdCreative(id, file, request.user!)
  })

  app.post('/api/admin/ads/campaigns/:id/pause', manage, async (request) => {
    const { id } = request.params as { id: string }
    return setAdCampaignStatus(id, 'paused', request.user!)
  })

  app.post('/api/admin/ads/campaigns/:id/activate', manage, async (request) => {
    const { id } = request.params as { id: string }
    return setAdCampaignStatus(id, 'active', request.user!)
  })

  app.delete('/api/admin/ads/campaigns/:id', manage, async (request) => {
    const { id } = request.params as { id: string }
    const query = z.object({ permanent: z.enum(['true', 'false', '1', '0']).optional() }).parse(request.query)
    return deleteAdCampaign(id, request.user!, query.permanent === 'true' || query.permanent === '1')
  })

  app.get('/api/admin/ads/campaigns/:id/stats', read, async (request) => {
    const { id } = request.params as { id: string }
    return getCampaignStats(id, statsQuery.parse(request.query))
  })

  app.get('/api/admin/ads/campaigns/:id/events', read, async (request) => {
    const { id } = request.params as { id: string }
    const query = z
      .object({
        type: z.enum(['impression', 'click', 'viewable']).default('click'),
        page: z.coerce.number().int().positive().default(1),
        pageSize: z.coerce.number().int().positive().max(50).default(20),
      })
      .parse(request.query)
    return listCampaignEvents(id, query)
  })
}
