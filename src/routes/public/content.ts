import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { z } from 'zod'
import { siteUrl } from '../../config.js'
import { archiveRange } from '../../lib/archive-range.js'
import { cacheGet, cacheSet, publicCacheKey } from '../../lib/cache.js'
import { buildRssFeed } from '../../lib/rss.js'
import { resolveRedirect } from '../../services/redirects.js'
import { getAllSettings, getOpinionPromo } from '../../services/settings.js'
import {
  getFeaturedContent,
  getGalleryBySlug,
  getPublishedArticleBySlug,
  getRssFeedItems,
  getSitemapData,
  listArchiveYears,
  listCategories,
  listPublishedArticles,
  listPublishedGalleries,
  listPublishedVideos,
  listTrending,
  searchPublished,
} from '../../services/public-content.js'

const pageQuery = z.object({
  page: z.coerce.number().int().positive().max(200).default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(12),
})

const articlesQuery = pageQuery.extend({
  category: z.string().max(64).optional(),
  author: z.string().max(96).optional(),
  tag: z.string().max(96).optional(),
  featured: z.enum(['true', 'false']).optional(),
  highlight: z.enum(['true', 'false']).optional(),
  indexable: z.enum(['true', 'false']).optional(),
  year: z.coerce.number().int().min(1990).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  day: z.coerce.number().int().min(1).max(31).optional(),
})

const searchQuery = pageQuery.extend({
  q: z.string().min(1).max(100),
})

const videosQuery = pageQuery.extend({
  category: z.string().max(64).optional(),
})

const trendingQuery = z.object({
  days: z.coerce.number().int().positive().max(30).default(3),
  limit: z.coerce.number().int().positive().max(20).default(8),
})

const featuredQuery = z.object({
  limit: z.coerce.number().int().positive().max(20).default(8),
})

function cacheControl(reply: FastifyReply, seconds: number) {
  reply.header('Cache-Control', `public, max-age=${seconds}, stale-while-revalidate=${seconds}`)
}

async function cachedJson<T>(
  request: { url: string },
  reply: FastifyReply,
  seconds: number,
  load: () => Promise<T>,
) {
  cacheControl(reply, seconds)
  const key = publicCacheKey(request.url)
  const hit = await cacheGet<T>(key)
  if (hit) {
    reply.header('X-Cache', 'HIT')
    return hit
  }
  const data = await load()
  await cacheSet(key, data, seconds)
  reply.header('X-Cache', 'MISS')
  return data
}

export const publicContentRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/public/opinion-promo', async (request, reply) => {
    return cachedJson(request, reply, 30, () => getOpinionPromo())
  })

  app.get('/api/public/articles', async (request, reply) => {
    const query = articlesQuery.parse(request.query)
    const range = query.year ? archiveRange(query.year, query.month, query.day) : null
    return cachedJson(request, reply, 30, () =>
      listPublishedArticles({
        page: query.page,
        pageSize: query.pageSize,
        categorySlug: query.category,
        tagSlug: query.tag,
        featured: query.featured ? query.featured === 'true' : undefined,
        highlight: query.highlight ? query.highlight === 'true' : undefined,
        respectNoindex: query.indexable === 'true',
        publishedFrom: range?.from,
        publishedTo: range?.to,
        author: query.author,
      }),
    )
  })

  app.get('/api/public/archive/years', async (request, reply) => {
    return cachedJson(request, reply, 120, async () => ({ years: await listArchiveYears() }))
  })

  app.get('/api/public/articles/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string }
    return cachedJson(request, reply, 30, () => getPublishedArticleBySlug(slug))
  })

  app.get('/api/public/categories', async (request, reply) => {
    return cachedJson(request, reply, 120, async () => ({ items: await listCategories() }))
  })

  app.get(
    '/api/public/search',
    { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const query = searchQuery.parse(request.query)
      return cachedJson(request, reply, 15, () =>
        searchPublished({ q: query.q, page: query.page, pageSize: query.pageSize }),
      )
    },
  )

  app.get('/api/public/featured', async (request, reply) => {
    const query = featuredQuery.parse(request.query)
    return cachedJson(request, reply, 30, () => getFeaturedContent(query.limit))
  })

  app.get('/api/public/videos', async (request, reply) => {
    const query = videosQuery.parse(request.query)
    return cachedJson(request, reply, 60, () =>
      listPublishedVideos({
        page: query.page,
        pageSize: query.pageSize,
        categorySlug: query.category,
      }),
    )
  })

  app.get('/api/public/galleries', async (request, reply) => {
    const query = pageQuery.parse(request.query)
    return cachedJson(request, reply, 60, () => listPublishedGalleries(query))
  })

  app.get('/api/public/galleries/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string }
    return cachedJson(request, reply, 60, () => getGalleryBySlug(slug))
  })

  app.get('/api/public/trending', async (request, reply) => {
    const query = trendingQuery.parse(request.query)
    return cachedJson(request, reply, 60, () => listTrending(query))
  })

  app.get('/api/public/sitemap-data', async (request, reply) => {
    return cachedJson(request, reply, 300, () => getSitemapData())
  })

  app.get('/sitemap.xml', async (request, reply) => {
    const data = await cachedJson(request, reply, 300, () => getSitemapData())
    cacheControl(reply, 300)
    return reply.type('application/xml; charset=utf-8').send(renderSitemap(data))
  })

  app.get('/api/public/rss.xml', async (_request, reply) => {
    try {
      const [items, config] = await Promise.all([getRssFeedItems(), getAllSettings()])
      const xml = buildRssFeed({
        title: String(config['site.name'] ?? 'Kwanza News'),
        link: siteUrl,
        description: String(config['site.tagline'] || config['site.name'] || 'Kwanza News'),
        selfUrl: `${siteUrl}/api/public/rss.xml`,
        items: items.map((item) => ({
          title: item.title,
          link: `${siteUrl}/${item.slug}`,
          description: item.summary,
          pubDate: item.publishedAt,
          category: item.categoryName,
          author: item.authorName,
        })),
      })
      cacheControl(reply, 300)
      // application/xml: o mesmo tipo que o sitemap, que o compress e o proxy já servem.
      return reply.type('application/xml; charset=utf-8').send(xml)
    } catch (error) {
      const detail = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
      console.log(`KN_RSS_FAIL ${detail}`)
      throw error
    }
  })

  app.get('/api/public/redirects/resolve', async (request, reply) => {
    const query = z.object({ path: z.string().min(1).max(255) }).parse(request.query)
    return cachedJson(request, reply, 60, () => resolveRedirect(query.path))
  })
}

function xml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function lastmod(value: unknown) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return `\n    <lastmod>${date.toISOString().slice(0, 10)}</lastmod>`
}

function renderSitemap(data: Awaited<ReturnType<typeof getSitemapData>>) {
  const urls = [
    { loc: `${siteUrl}/`, lastmod: null as unknown },
    ...data.categories.map((item) => ({ loc: `${siteUrl}/${item.slug}`, lastmod: item.updatedAt })),
    ...data.articles.map((item) => ({
      loc: `${siteUrl}/${item.slug}`,
      lastmod: item.updatedAt ?? item.publishedAt,
    })),
    ...data.videos.map((item) => ({
      loc: `${siteUrl}/videos/${item.slug}`,
      lastmod: item.updatedAt ?? item.publishedAt,
    })),
    ...data.galleries.map((item) => ({
      loc: `${siteUrl}/galeria/${item.slug}`,
      lastmod: item.updatedAt ?? item.publishedAt,
    })),
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (item) => `  <url>
    <loc>${xml(item.loc)}</loc>${lastmod(item.lastmod)}
  </url>`,
  )
  .join('\n')}
</urlset>
`
}
