import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { env, isAdminOrigin, isProd } from '../config.js'
import { forbidden } from './errors.js'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function csrfTokenFor(sessionToken: string) {
  return createHmac('sha256', env.SESSION_SECRET).update(`csrf|${sessionToken}`).digest('base64url')
}

function headerValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0]
  return value
}

function originFromRequest(request: FastifyRequest): string | null {
  const origin = headerValue(request.headers.origin)
  if (origin) return origin
  const referer = headerValue(request.headers.referer)
  if (!referer) return null
  try {
    return new URL(referer).origin
  } catch {
    return null
  }
}

function tokensMatch(expected: string, received: string) {
  const a = Buffer.from(expected)
  const b = Buffer.from(received)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** Origem do painel (ou ausência em desenvolvimento, para curl/smoke). */
export function assertAdminOrigin(request: FastifyRequest) {
  const origin = originFromRequest(request)
  if (!origin) {
    if (!isProd) return
    throw forbidden('Origem do pedido não autorizada.')
  }
  if (!isAdminOrigin(origin)) {
    throw forbidden('Origem do pedido não autorizada.')
  }
}

export function assertCsrf(request: FastifyRequest) {
  const sessionToken = request.cookies[env.SESSION_COOKIE_NAME]
  if (!sessionToken) throw forbidden('Pedido CSRF inválido.')
  const received = headerValue(request.headers['x-csrf-token']) ?? ''
  if (!received || !tokensMatch(csrfTokenFor(sessionToken), received)) {
    throw forbidden('Pedido CSRF inválido.')
  }
}

export async function adminMutationGuard(request: FastifyRequest, _reply: FastifyReply) {
  if (!MUTATING.has(request.method)) return
  if (!request.url.startsWith('/api/admin/')) return

  assertAdminOrigin(request)

  const path = request.url.split('?')[0]
  const unauthenticated =
    path === '/api/admin/session' && request.method === 'POST' ||
    path === '/api/admin/password-reset' ||
    path === '/api/admin/password-reset/confirm'
  if (unauthenticated) return

  assertCsrf(request)
}
