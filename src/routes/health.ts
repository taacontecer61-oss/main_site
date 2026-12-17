import type { FastifyPluginAsync } from 'fastify'
import { sql } from 'drizzle-orm'
import { db } from '../db/index.js'

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => ({ ok: true, service: 'kwanza-news-api' }))

  app.get('/health', async () => {
    await db.execute(sql`SELECT 1`)
    return { ok: true, service: 'kwanza-news-api' }
  })
}
