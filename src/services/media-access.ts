import { and, eq, isNull, like, lte, or } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  articles,
  galleries,
  galleryPhotos,
  mediaUsages,
  settings,
  videos,
} from '../db/schema/index.js'
import { PERMISSIONS } from '../lib/permissions.js'
import type { AuthUser } from './auth.js'

function publishedNow() {
  return new Date()
}

/** Ficheiro referenciado por conteúdo actualmente público. */
export async function mediaIsPublic(mediaId: string) {
  const now = publishedNow()
  const needle = `%/media/${mediaId}/%`

  const [usage] = await db
    .select({ id: mediaUsages.id })
    .from(mediaUsages)
    .leftJoin(articles, and(eq(mediaUsages.entityType, 'article'), eq(mediaUsages.entityId, articles.id)))
    .leftJoin(galleries, and(eq(mediaUsages.entityType, 'gallery'), eq(mediaUsages.entityId, galleries.id)))
    .leftJoin(videos, and(eq(mediaUsages.entityType, 'video'), eq(mediaUsages.entityId, videos.id)))
    .where(
      and(
        eq(mediaUsages.mediaId, mediaId),
        or(
          and(
            eq(mediaUsages.entityType, 'article'),
            eq(articles.status, 'published'),
            isNull(articles.deletedAt),
            lte(articles.publishedAt, now),
          ),
          and(eq(mediaUsages.entityType, 'gallery'), eq(galleries.isPublished, true), lte(galleries.publishedAt, now)),
          and(eq(mediaUsages.entityType, 'video'), eq(videos.isPublished, true), lte(videos.publishedAt, now)),
        ),
      ),
    )
    .limit(1)
  if (usage) return true

  const [cover] = await db
    .select({ id: articles.id })
    .from(articles)
    .where(
      and(
        eq(articles.status, 'published'),
        isNull(articles.deletedAt),
        lte(articles.publishedAt, now),
        or(eq(articles.coverMediaId, mediaId), eq(articles.ogImageMediaId, mediaId), like(articles.contentHtml, needle)),
      ),
    )
    .limit(1)
  if (cover) return true

  const [gallery] = await db
    .select({ id: galleries.id })
    .from(galleries)
    .leftJoin(galleryPhotos, eq(galleryPhotos.galleryId, galleries.id))
    .where(
      and(
        eq(galleries.isPublished, true),
        lte(galleries.publishedAt, now),
        or(eq(galleryPhotos.mediaId, mediaId), like(galleries.coverUrl, needle)),
      ),
    )
    .limit(1)
  if (gallery) return true

  const [video] = await db
    .select({ id: videos.id })
    .from(videos)
    .where(and(eq(videos.isPublished, true), lte(videos.publishedAt, now), like(videos.thumbnailUrl, needle)))
    .limit(1)
  if (video) return true

  const [setting] = await db
    .select({ valueJson: settings.valueJson })
    .from(settings)
    .where(eq(settings.key, 'opinion.image_media_id'))
    .limit(1)
  if (setting?.valueJson?.includes(mediaId)) return true

  return false
}

export function canViewPrivateMedia(user: AuthUser | null) {
  if (!user) return false
  return (
    user.permissions.includes(PERMISSIONS.MEDIA_UPLOAD) ||
    user.permissions.includes(PERMISSIONS.ARTICLES_READ) ||
    user.permissions.includes(PERMISSIONS.MEDIA_DELETE)
  )
}
