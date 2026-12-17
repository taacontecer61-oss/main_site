import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { createOpinion } from '../../services/opinions.js'

const submitBody = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(191),
  subject: z.string().trim().min(3).max(255),
  body: z.string().trim().min(20).max(5000),
})

export const publicOpinionRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/api/public/opinions',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = submitBody.parse(request.body)
      const result = await createOpinion({
        name: body.name,
        email: body.email.toLowerCase(),
        subject: body.subject,
        body: body.body,
      })
      return reply.code(201).send(result)
    },
  )
}
