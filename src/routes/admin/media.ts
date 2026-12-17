import type { FastifyPluginAsync } from 'fastify'
import { createReadStream } from 'node:fs'
import { access } from 'node:fs/promises'
import { z } from 'zod'
import { PERMISSIONS } from '../../lib/permissions.js'
import { listQuerySchema } from '../../lib/pagination.js'
import {
  deleteMedia,
  listMedia,
  resolveMediaFile,
  saveUploadedMedia,
  updateMediaMeta,
} from '../../services/media.js'
import { canViewPrivateMedia, mediaIsPublic } from '../../services/media-access.js'

const mediaListQuery = listQuerySchema.extend({
  unused: z.enum(['true', 'false', '1', '0']).optional(),
})

const metaBody = z.object({
  altText: z.string().max(255).nullable().optional(),
  caption: z.string().max(255).nullable().optional(),
  credit: z.string().max(255).nullable().optional(),
})

export const adminMediaRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/api/admin/media',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.MEDIA_UPLOAD)],
    },
    async (request) => {
      const query = mediaListQuery.parse(request.query)
      return listMedia({
        page: query.page,
        pageSize: query.pageSize,
        q: query.q,
        unused: query.unused === 'true' || query.unused === '1',
      })
    },
  )

  app.post(
    '/api/admin/media',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.MEDIA_UPLOAD)],
    },
    async (request, reply) => {
      const file = await request.file()
      if (!file) {
        return reply.code(400).send({
          error: { code: 'FILE_REQUIRED', message: 'Envie um ficheiro.' },
        })
      }
      const fields = file.fields as Record<string, { value?: string } | undefined>
      const media = await saveUploadedMedia({
        filename: file.filename,
        mimetype: file.mimetype,
        file: file.file,
        uploadedByUserId: request.user!.id,
        altText: fields.altText?.value,
        caption: fields.caption?.value,
        credit: fields.credit?.value,
      })
      return reply.code(201).send(media)
    },
  )

  app.patch(
    '/api/admin/media/:id',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.MEDIA_UPLOAD)],
    },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
      const body = metaBody.parse(request.body)
      return updateMediaMeta(id, body, request.user!)
    },
  )

  app.delete(
    '/api/admin/media/:id',
    {
      preHandler: [app.authenticate, app.requirePermission(PERMISSIONS.MEDIA_DELETE)],
    },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
      const query = z.object({ force: z.enum(['true', 'false', '1', '0']).optional() }).parse(request.query)
      return deleteMedia(id, request.user!, {
        force: query.force === 'true' || query.force === '1',
      })
    },
  )

  app.get('/media/:id/:variant', async (request, reply) => {
    const parsed = z
      .object({
        id: z.string().uuid(),
        variant: z.enum(['original', 'thumb', 'card', 'hero']),
      })
      .safeParse(request.params)
    if (!parsed.success) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Ficheiro não encontrado.' } })
    }
    const { id, variant } = parsed.data
    const isPublic = await mediaIsPublic(id)
    if (!isPublic && !canViewPrivateMedia(request.user)) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Ficheiro não encontrado.' } })
    }
    const file = await resolveMediaFile(id, variant)
    try {
      await access(file.path)
    } catch {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Ficheiro em falta.' } })
    }
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Cache-Control', isPublic ? 'public, max-age=300, must-revalidate' : 'private, no-store')
    reply.type(file.mimeType)
    return reply.send(createReadStream(file.path))
  })
}
