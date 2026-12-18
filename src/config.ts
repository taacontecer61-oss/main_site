import { config as loadEnv } from 'dotenv'
import { z } from 'zod'
import { homedir } from 'node:os'
import { resolve, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
loadEnv({ path: resolve(root, '../.env') })

function emptyToUndefined(value: unknown) {
  return value === '' ? undefined : value
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_HOST: z.string().min(1),
  DATABASE_PORT: z.coerce.number().int().positive().default(3306),
  DATABASE_USER: z.string().min(1),
  DATABASE_PASSWORD: z.string().min(1),
  DATABASE_NAME: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  SESSION_COOKIE_NAME: z.string().default('kn_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  CORS_ORIGIN: z.string().min(1),
  /** true quando o alojamento está atrás de Cloudflare/CDN que escreve cabeçalhos de país. */
  GEO_HEADERS: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  TIMEZONE: z.string().default('Africa/Luanda'),
  SEED_ADMIN_EMAIL: z.email(),
  SEED_ADMIN_PASSWORD: z.string().min(12),
  SEED_ADMIN_NAME: z.string().min(1),
  MEDIA_ROOT: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  /** URL pública do site (RSS, links absolutos). Por omissão, a primeira origem CORS. */
  SITE_URL: z.url().optional(),
  /** URL do painel. Usada na ligação de recuperação de palavra-passe. */
  ADMIN_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  /** false, true ou número de proxies de confiança. Vazio: 1 em produção, false em desenvolvimento. */
  TRUST_PROXY: z.preprocess(emptyToUndefined, z.string().optional()),
  DATABASE_POOL_SIZE: z.coerce.number().int().positive().max(100).default(10),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  CDN_BASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  WEB_CONCURRENCY: z.coerce.number().int().positive().max(16).default(1),
  SMTP_HOST: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_PASSWORD: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_FROM: z.preprocess(emptyToUndefined, z.string().optional()),
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n')
  throw new Error(`Configuração inválida (.env):\n${details}`)
}

const corsOrigins = parsed.data.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
if (corsOrigins.includes('*')) {
  throw new Error('Configuração inválida (.env):\nCORS_ORIGIN: * não é permitido com cookies de sessão.')
}
if (parsed.data.NODE_ENV === 'production') {
  const loopback = corsOrigins.filter((origin) => {
    try {
      const host = new URL(origin).hostname
      return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
    } catch {
      return true
    }
  })
  if (loopback.length) {
    throw new Error('Configuração inválida (.env):\nCORS_ORIGIN: origens locais não são permitidas em produção.')
  }
}

const PLACEHOLDER_SECRETS = [
  'dev-only-change-this-to-a-long-random-secret',
  'troque-por-um-segredo-aleatorio-com-32-ou-mais-caracteres',
]
if (parsed.data.NODE_ENV === 'production' && PLACEHOLDER_SECRETS.includes(parsed.data.SESSION_SECRET)) {
  throw new Error('Configuração inválida (.env):\nSESSION_SECRET: substitua o valor de exemplo antes de produção.')
}

export const env = {
  ...parsed.data,
  DATABASE_HOST: productionDatabaseHost(parsed.data.DATABASE_HOST),
  DATABASE_USER: productionDatabaseUser(parsed.data.DATABASE_USER),
  DATABASE_NAME: productionDatabaseName(parsed.data.DATABASE_NAME),
  corsOrigins,
  mediaRoot:
    parsed.data.MEDIA_ROOT ??
    (parsed.data.NODE_ENV === 'production'
      ? persistentMediaRoot(root)
      : resolve(root, '../storage/media')),
}

/**
 * Na Hostinger o MySQL do alojamento escuta em 127.0.0.1.
 * Um nome sem ponto (por exemplo o nome da base) não resolve e a API não arranca.
 */
function onHostinger() {
  return root.includes(`${sep}hbuilds${sep}`)
}

function productionDatabaseHost(host: string) {
  if (!onHostinger()) return host
  if (host === 'localhost' || host === '::1' || host === '[::1]') return '127.0.0.1'
  if (!host.includes('.') && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return '127.0.0.1'
  return host
}

/** O painel ficou com o nome da base no lugar do utilizador MySQL. */
function productionDatabaseUser(user: string) {
  if (!onHostinger()) return user
  if (user === 'u309534564_kwanza_news' || user === 'root') return 'u309534564_kwanzanews'
  return user
}

function productionDatabaseName(name: string) {
  if (!onHostinger()) return name
  if (name === 'u309534564_kwanzanews' || name === 'kwanza_news' || name === 'kwanzanews') {
    return 'u309534564_kwanza_news'
  }
  return name
}

/**
 * Na Hostinger o HOME aponta para public_html, que o próximo deploy do site apaga.
 * As imagens ficam ao lado, em domains/<domínio>/private, fora de public_html e de hbuilds.
 */
function persistentMediaRoot(distDir: string) {
  const appRoot = resolve(distDir, '..')
  const marker = `${sep}domains${sep}`
  const at = appRoot.indexOf(marker)
  if (at === -1) return resolve(homedir(), 'kwanza-news-media')
  const domain = appRoot.slice(at + marker.length).split(sep)[0]
  if (!domain) return resolve(homedir(), 'kwanza-news-media')
  return resolve(appRoot.slice(0, at), 'domains', domain, 'private', 'kwanza-news-media')
}

export const isProd = env.NODE_ENV === 'production'

export const siteUrl = (
  parsed.data.SITE_URL ??
  env.corsOrigins[0] ??
  'http://localhost:5173'
).replace(/\/+$/, '')

export const adminUrl = (env.ADMIN_URL ?? (isProd ? siteUrl : 'http://localhost:5174')).replace(/\/+$/, '')

function originOf(url: string) {
  try {
    return new URL(url).origin
  } catch {
    return url.replace(/\/+$/, '')
  }
}

/** Origens autorizadas a autenticar o painel e a emitir pedidos mutáveis da API admin. */
export const adminOrigins = [
  ...new Set(
    [
      originOf(adminUrl),
      ...(!isProd
        ? ['http://localhost:5174', 'http://127.0.0.1:5174']
        : []),
    ].filter(Boolean),
  ),
]

export const trustGeoHeaders = env.GEO_HEADERS === 'true'

export function isAdminOrigin(origin: string) {
  if (adminOrigins.includes(origin)) return true
  if (isProd) return false
  try {
    const url = new URL(origin)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1'
    return local && url.port === '5174'
  } catch {
    return false
  }
}

/** Número de saltos de proxy em que o IP do cliente é de confiança. */
export function trustProxySetting(): boolean | ((address: string, hop: number) => boolean) {
  const raw = env.TRUST_PROXY
  const hops =
    raw == null ? (isProd ? 1 : 0) : raw === 'true' ? Number.POSITIVE_INFINITY : raw === 'false' ? 0 : Number(raw)
  if (!Number.isInteger(hops) && hops !== Number.POSITIVE_INFINITY) return isProd
  if (hops === Number.POSITIVE_INFINITY) {
    if (isProd) {
      throw new Error('Configuração inválida (.env):\nTRUST_PROXY: true não é permitido em produção. Use o número de saltos.')
    }
    return true
  }
  if (hops <= 0) return false
  return (_address, hop) => hop < hops
}

export function mediaPublicUrl(path: string) {
  if (!env.CDN_BASE_URL) return path
  return `${env.CDN_BASE_URL.replace(/\/+$/, '')}${path}`
}
