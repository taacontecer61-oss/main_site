import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { and, eq, inArray, isNull, like, or } from 'drizzle-orm'
import { env } from '../config.js'
import { db, type DbTx } from '../db/index.js'
import {
  articleGalleryItems,
  articles,
  galleries,
  galleryPhotos,
  mediaAssets,
  mediaUsages,
  videos,
} from '../db/schema/index.js'
import { invalidatePublicContent } from '../lib/cache.js'
import { conflict, forbidden } from '../lib/errors.js'
import { ROLE_SLUGS } from '../lib/permissions.js'
import { stripMediaFromHtml, stripMediaFromJson } from '../lib/strip-media-ref.js'
import type { AuthUser } from './auth.js'
import { writeAuditLog } from './audit.js'

const DERIVATIVES = ['thumb', 'card', 'hero'] as const

export type LinkedContent = {
  kind: 'article' | 'gallery' | 'video'
  id: string
  title: string
  label: string
}

function mediaNeedle(mediaId: string) {
  return `%/media/${mediaId}/%`
}

function canPurgePublished(user: AuthUser) {
  return user.roles.includes(ROLE_SLUGS.ADMIN) || user.roles.includes(ROLE_SLUGS.SUPERADMIN)
}

async function collectPublishedLinks(tx: DbTx, mediaId: string): Promise<LinkedContent[]> {
  const needle = mediaNeedle(mediaId)
  const links: LinkedContent[] = []

  const galleryArticleRows = await tx
    .selectDistinct({ articleId: articleGalleryItems.articleId })
    .from(articleGalleryItems)
    .where(eq(articleGalleryItems.mediaId, mediaId))
  const galleryArticleIds = galleryArticleRows.map((row) => row.articleId)

  const articleFilters = [
    eq(articles.coverMediaId, mediaId),
    eq(articles.ogImageMediaId, mediaId),
    like(articles.contentHtml, needle),
    like(articles.contentJson, needle),
    ...(galleryArticleIds.length ? [inArray(articles.id, galleryArticleIds)] : []),
  ]
  const articleRows = await tx
    .select({ id: articles.id, title: articles.title, status: articles.status })
    .from(articles)
    .where(and(isNull(articles.deletedAt), or(...articleFilters)))

  for (const row of articleRows) {
    if (row.status === 'published') {
      links.push({ kind: 'article', id: row.id, title: row.title, label: 'Artigo' })
    } else if (row.status === 'scheduled') {
      links.push({ kind: 'article', id: row.id, title: row.title, label: 'Artigo agendado' })
    }
  }

  const photoRows = await tx
    .selectDistinct({ galleryId: galleryPhotos.galleryId })
    .from(galleryPhotos)
    .where(or(eq(galleryPhotos.mediaId, mediaId), like(galleryPhotos.src, needle)))
  const photoGalleryIds = photoRows.map((row) => row.galleryId)
  const galleryFilters = [
    like(galleries.coverUrl, needle),
    ...(photoGalleryIds.length ? [inArray(galleries.id, photoGalleryIds)] : []),
  ]
  const galleryRows = await tx
    .select({ id: galleries.id, title: galleries.title, isPublished: galleries.isPublished })
    .from(galleries)
    .where(or(...galleryFilters))
  for (const row of galleryRows) {
    if (!row.isPublished) continue
    links.push({ kind: 'gallery', id: row.id, title: row.title, label: 'Galeria' })
  }

  const videoRows = await tx
    .select({ id: videos.id, title: videos.title, isPublished: videos.isPublished })
    .from(videos)
    .where(like(videos.thumbnailUrl, needle))
  for (const row of videoRows) {
    if (!row.isPublished) continue
    links.push({ kind: 'video', id: row.id, title: row.title, label: 'Vídeo' })
  }

  return links
}

async function purgeAndDetach(tx: DbTx, mediaId: string, links: LinkedContent[], actorUserId: string) {
  const needle = mediaNeedle(mediaId)
  const purgeArticles = new Set(links.filter((link) => link.kind === 'article').map((link) => link.id))

  const galleryArticleRows = await tx
    .selectDistinct({ articleId: articleGalleryItems.articleId })
    .from(articleGalleryItems)
    .where(eq(articleGalleryItems.mediaId, mediaId))
  const galleryArticleIds = galleryArticleRows.map((row) => row.articleId)
  const articleFilters = [
    eq(articles.coverMediaId, mediaId),
    eq(articles.ogImageMediaId, mediaId),
    like(articles.contentHtml, needle),
    like(articles.contentJson, needle),
    ...(galleryArticleIds.length ? [inArray(articles.id, galleryArticleIds)] : []),
  ]
  const articleRows = await tx
    .select({
      id: articles.id,
      version: articles.version,
      contentHtml: articles.contentHtml,
      contentJson: articles.contentJson,
      coverMediaId: articles.coverMediaId,
      ogImageMediaId: articles.ogImageMediaId,
    })
    .from(articles)
    .where(and(isNull(articles.deletedAt), or(...articleFilters)))

  const now = new Date()
  for (const article of articleRows) {
    const purge = purgeArticles.has(article.id)
    await tx
      .update(articles)
      .set({
        coverMediaId: article.coverMediaId === mediaId ? null : article.coverMediaId,
        ogImageMediaId: article.ogImageMediaId === mediaId ? null : article.ogImageMediaId,
        contentHtml: stripMediaFromHtml(article.contentHtml, mediaId),
        contentJson: stripMediaFromJson(article.contentJson, mediaId),
        version: article.version + 1,
        updatedByUserId: actorUserId,
        ...(purge ? { deletedAt: now, featured: false, highlight: false } : {}),
      })
      .where(eq(articles.id, article.id))
  }

  await tx.update(articles).set({ coverMediaId: null }).where(eq(articles.coverMediaId, mediaId))
  await tx.update(articles).set({ ogImageMediaId: null }).where(eq(articles.ogImageMediaId, mediaId))
  await tx.delete(articleGalleryItems).where(eq(articleGalleryItems.mediaId, mediaId))

  const purgeGalleries = links.filter((link) => link.kind === 'gallery').map((link) => link.id)
  if (purgeGalleries.length) {
    await tx.delete(galleryPhotos).where(inArray(galleryPhotos.galleryId, purgeGalleries))
    await tx.delete(galleries).where(inArray(galleries.id, purgeGalleries))
    await tx
      .delete(mediaUsages)
      .where(and(eq(mediaUsages.entityType, 'gallery'), inArray(mediaUsages.entityId, purgeGalleries)))
  }

  const photoRows = await tx
    .selectDistinct({ galleryId: galleryPhotos.galleryId })
    .from(galleryPhotos)
    .where(or(eq(galleryPhotos.mediaId, mediaId), like(galleryPhotos.src, needle)))
  const coverRows = await tx
    .select({ id: galleries.id })
    .from(galleries)
    .where(like(galleries.coverUrl, needle))
  const leftoverGalleryIds = [
    ...new Set([...photoRows.map((row) => row.galleryId), ...coverRows.map((row) => row.id)]),
  ]
  for (const galleryId of leftoverGalleryIds) {
    await tx
      .delete(galleryPhotos)
      .where(
        and(
          eq(galleryPhotos.galleryId, galleryId),
          or(eq(galleryPhotos.mediaId, mediaId), like(galleryPhotos.src, needle)),
        ),
      )
    const remaining = await tx
      .select({ src: galleryPhotos.src })
      .from(galleryPhotos)
      .where(eq(galleryPhotos.galleryId, galleryId))
    const [gallery] = await tx
      .select({ id: galleries.id, coverUrl: galleries.coverUrl, isPublished: galleries.isPublished })
      .from(galleries)
      .where(eq(galleries.id, galleryId))
      .limit(1)
    if (!gallery) continue
    if (!remaining.length && !gallery.isPublished) {
      await tx.delete(galleries).where(eq(galleries.id, galleryId))
      await tx
        .delete(mediaUsages)
        .where(and(eq(mediaUsages.entityType, 'gallery'), eq(mediaUsages.entityId, galleryId)))
      continue
    }
    if (gallery.coverUrl.includes(`/media/${mediaId}/`) && remaining[0]) {
      await tx.update(galleries).set({ coverUrl: remaining[0].src }).where(eq(galleries.id, galleryId))
    }
  }

  const purgeVideos = links.filter((link) => link.kind === 'video').map((link) => link.id)
  if (purgeVideos.length) {
    await tx.delete(videos).where(inArray(videos.id, purgeVideos))
    await tx
      .delete(mediaUsages)
      .where(and(eq(mediaUsages.entityType, 'video'), inArray(mediaUsages.entityId, purgeVideos)))
  }
  await tx
    .update(videos)
    .set({ thumbnailUrl: '' })
    .where(and(eq(videos.isPublished, false), like(videos.thumbnailUrl, needle)))

  await tx.delete(mediaUsages).where(eq(mediaUsages.mediaId, mediaId))
  await tx.delete(mediaAssets).where(eq(mediaAssets.id, mediaId))
}

export async function removeStoredMedia(
  media: { id: string; storageKey: string },
  user: AuthUser,
  opts?: { force?: boolean },
) {
  const force = opts?.force === true
  let removed: LinkedContent[] = []

  await db.transaction(async (tx) => {
    const links = await collectPublishedLinks(tx, media.id)
    if (links.length && !force) {
      const allowed = canPurgePublished(user)
      throw conflict(
        'MEDIA_IN_USE',
        allowed
          ? 'Esta imagem está ligada a conteúdo publicado. Se a eliminar, esse conteúdo também é apagado.'
          : 'Esta imagem está ligada a conteúdo publicado. Só um administrador pode eliminá-la juntamente com esse conteúdo.',
        { items: links },
      )
    }
    if (links.length && !canPurgePublished(user)) {
      throw forbidden(
        'Só um administrador ou superadministrador pode eliminar conteúdo publicado juntamente com a imagem.',
      )
    }
    await purgeAndDetach(tx, media.id, links, user.id)
    removed = links
  })

  const absolute = join(env.mediaRoot, media.storageKey)
  await unlink(absolute).catch(() => undefined)
  const folder = media.id.slice(0, 2)
  await Promise.all(
    DERIVATIVES.map((variant) =>
      unlink(join(env.mediaRoot, folder, `${media.id}-${variant}.webp`)).catch(() => undefined),
    ),
  )

  await writeAuditLog({
    actorUserId: user.id,
    action: 'media.delete',
    entityType: 'media',
    entityId: media.id,
    meta: {
      removed: removed.map((item) => ({ kind: item.kind, id: item.id, title: item.title })),
    },
  })
  for (const item of removed) {
    await writeAuditLog({
      actorUserId: user.id,
      action: `${item.kind}.delete`,
      entityType: item.kind,
      entityId: item.id,
      meta: { reason: 'media.delete', mediaId: media.id },
    })
  }
  if (removed.length) void invalidatePublicContent()

  return { ok: true as const, removed: removed.length }
}
