import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { resolveCountryCode } from '../../lib/geo.js'
import { jurisdictionBucket } from '../../lib/jurisdiction.js'
import { getPublicCookiePolicy, listCategories } from '../../services/cookie-catalog.js'
import { getConsentPreferences, recordConsent, recordNotice, withdrawConsent } from '../../services/consent.js'

const visitorId = z.string().uuid()
const preferences = z
  .object({
    preferences: z.boolean().optional(),
    analytics: z.boolean().optional(),
    marketing: z.boolean().optional(),
    personalization: z.boolean().optional(),
  })
  .optional()

const decisionBody = z.object({
  visitorId,
  action: z.enum(['accept_all', 'reject_optional', 'custom']),
  preferences,
  policyVersion: z.string().min(4).max(32),
})

const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }

function jurisdictionOf(request: FastifyRequest) {
  return jurisdictionBucket(
    resolveCountryCode(request.headers as Record<string, string | string[] | undefined>, request.ip),
  )
}

export const publicConsentRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/cookies/categories', async (request) => ({
    categories: await listCategories({ activeOnly: true }),
    jurisdiction: jurisdictionOf(request),
  }))

  app.get('/api/cookies/policy', async (request) =>
    getPublicCookiePolicy(jurisdictionOf(request)),
  )

  app.get('/api/consent/preferences', limit, async (request) => {
    const header = request.headers['x-kn-consent']
    const fromHeader = Array.isArray(header) ? header[0] : header
    const query = z.object({ visitorId: visitorId.optional() }).parse(request.query)
    const id = fromHeader || query.visitorId
    if (!id) {
      return request.server.httpErrors.badRequest('Identificador do visitante em falta.')
    }
    return getConsentPreferences(visitorId.parse(id))
  })

  app.post('/api/consent', limit, async (request) => {
    const body = decisionBody.parse(request.body)
    return recordConsent({
      visitorId: body.visitorId,
      action: body.action,
      preferences: body.preferences,
      policyVersion: body.policyVersion,
      jurisdiction: jurisdictionOf(request),
    })
  })

  app.put('/api/consent/preferences', limit, async (request) => {
    const body = decisionBody.parse(request.body)
    return recordConsent({
      visitorId: body.visitorId,
      action: body.action,
      preferences: body.preferences,
      policyVersion: body.policyVersion,
      jurisdiction: jurisdictionOf(request),
    })
  })

  app.post('/api/consent/withdraw', limit, async (request) => {
    const body = z
      .object({
        visitorId,
        policyVersion: z.string().min(4).max(32),
      })
      .parse(request.body)
    return withdrawConsent({
      visitorId: body.visitorId,
      policyVersion: body.policyVersion,
      jurisdiction: jurisdictionOf(request),
    })
  })

  app.post(
    '/api/consent/notice',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const body = z
        .object({
          visitorId,
          policyVersion: z.string().min(4).max(32),
        })
        .parse(request.body)
      return recordNotice(body.visitorId, body.policyVersion)
    },
  )
}
