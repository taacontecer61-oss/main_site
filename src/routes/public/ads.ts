import { createReadStream } from 'node:fs'
import { access } from 'node:fs/promises'
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { AD_EVENT_TYPES, AD_SLOT_SLUGS, isBotUserAgent } from '../../lib/ads.js'
import { getPublicAds, resolvePublicCreative } from '../../services/ads.js'
import { recordAdEvent } from '../../services/ads-metrics.js'

const eventBody = z.object({
  type: z.enum(AD_EVENT_TYPES),
  campaignId: z.string().uuid(),
  slot: z.enum(AD_SLOT_SLUGS),
  sessionId: z.string().uuid(),
  viewId: z.string().uuid(),
  visibleMs: z.coerce.number().int().min(0).max(3_600_000).optional(),
})

export const publicAdsRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/api/public/ads',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    async (_request, reply) => {
      reply.header('Cache-Control', 'public, max-age=15')
      return getPublicAds()
    },
  )

  app.get(
    '/api/public/ads/creative/:id',
    { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      const file = await resolvePublicCreative(id)
      try {
        await access(file.path)
      } catch {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Ficheiro em falta.' } })
      }
      reply.header('X-Content-Type-Options', 'nosniff')
      reply.header('Cache-Control', 'public, max-age=60')
      reply.type(file.mimeType)
      return reply.send(createReadStream(file.path))
    },
  )

  app.post(
    '/api/public/ads/events',
    { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userAgent = String(request.headers['user-agent'] ?? '')
      if (isBotUserAgent(userAgent)) {
        return reply.code(202).send({ ok: true, recorded: false })
      }
      const body = eventBody.parse(request.body)
      const result = await recordAdEvent({ ...body, ip: request.ip })
      return reply.code(202).send({ ok: true, ...result })
    },
  )
}
