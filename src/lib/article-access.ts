import { and, eq, or } from 'drizzle-orm'
import { articles } from '../db/schema/index.js'
import { forbidden } from './errors.js'
import { PERMISSIONS } from './permissions.js'
import type { AuthUser } from '../services/auth.js'

/** Quem vê o fluxo editorial completo, incluindo rascunhos alheios. */
export function canSeeAllArticles(user: AuthUser) {
  return (
    user.permissions.includes(PERMISSIONS.ARTICLES_EDIT_ANY) ||
    user.permissions.includes(PERMISSIONS.ARTICLES_APPROVE) ||
    user.permissions.includes(PERMISSIONS.ARTICLES_PUBLISH) ||
    user.permissions.includes(PERMISSIONS.ARTICLES_PUBLISH_DIRECT) ||
    user.permissions.includes(PERMISSIONS.ARTICLES_SCHEDULE) ||
    user.permissions.includes(PERMISSIONS.USERS_MANAGE)
  )
}

export function canReadArticle(
  user: AuthUser,
  article: { createdByUserId: string | null; authorUserId: string | null; status: string },
) {
  if (canSeeAllArticles(user)) return true
  if (article.status === 'published') return true
  return article.createdByUserId === user.id || article.authorUserId === user.id
}

export function requireReadableArticle(
  user: AuthUser,
  article: { createdByUserId: string | null; authorUserId: string | null; status: string },
) {
  if (!canReadArticle(user, article)) throw forbidden()
}

/** Filtro SQL para listas: próprios + publicados, salvo visão editorial total. */
export function articleReadScope(user: AuthUser) {
  if (canSeeAllArticles(user)) return undefined
  return or(
    eq(articles.status, 'published'),
    eq(articles.createdByUserId, user.id),
    eq(articles.authorUserId, user.id),
  )
}

export function articleScopeAnd(user: AuthUser, extra: ReturnType<typeof and>) {
  const scope = articleReadScope(user)
  return scope ? and(extra, scope) : extra
}
