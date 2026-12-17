import { eq, inArray } from 'drizzle-orm'
import { env, mediaPublicUrl } from '../config.js'
import { db } from '../db/index.js'
import { mediaAssets, settings } from '../db/schema/index.js'
import { invalidatePublicContent } from '../lib/cache.js'
import { badRequest, forbidden } from '../lib/errors.js'
import { requireAll } from '../lib/guards.js'
import { PERMISSIONS, ROLE_SLUGS } from '../lib/permissions.js'
import type { AuthUser } from './auth.js'
import { writeAuditLog } from './audit.js'

type SettingDefinition = {
  default: string | boolean
  parse: (value: unknown) => string | boolean
}

function stringSetting(label: string, max: number, opts?: { allowEmpty?: boolean }) {
  return (value: unknown) => {
    if (typeof value !== 'string') throw badRequest('INVALID_SETTING', `«${label}» deve ser texto.`)
    const trimmed = value.trim()
    if (!trimmed && !opts?.allowEmpty) {
      throw badRequest('INVALID_SETTING', `«${label}» não pode ficar vazio.`)
    }
    if (trimmed.length > max) {
      throw badRequest('INVALID_SETTING', `«${label}» excede ${max} caracteres.`)
    }
    return trimmed
  }
}

function booleanSetting(label: string) {
  return (value: unknown) => {
    if (typeof value !== 'boolean') {
      throw badRequest('INVALID_SETTING', `«${label}» deve ser verdadeiro ou falso.`)
    }
    return value
  }
}

function timezoneSetting(value: unknown) {
  const timezone = stringSetting('Fuso horário', 64)(value) as string
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone })
  } catch {
    throw badRequest('INVALID_SETTING', 'Fuso horário inválido (ex.: Africa/Luanda).')
  }
  return timezone
}

export const SETTING_DEFINITIONS = {
  'site.timezone': { default: env.TIMEZONE, parse: timezoneSetting },
  'site.name': { default: 'Kwanza News', parse: stringSetting('Nome do site', 120) },
  'site.tagline': { default: '', parse: stringSetting('Slogan', 255, { allowEmpty: true }) },
  'editorial.categories_locked': {
    default: true,
    parse: booleanSetting('Categorias bloqueadas'),
  },
  'analytics.enabled': { default: true, parse: booleanSetting('Analítica activa') },
  'opinion.image_media_id': {
    default: '',
    parse: stringSetting('Imagem de opiniões', 36, { allowEmpty: true }),
  },
  'consent.ttl_days': {
    default: '180',
    parse: (value: unknown) => {
      const raw = typeof value === 'number' ? String(value) : value
      const text = stringSetting('Validade do consentimento', 4)(raw)
      const days = Number(text)
      if (!Number.isInteger(days) || days < 30 || days > 730) {
        throw badRequest(
          'INVALID_SETTING',
          'A validade do consentimento deve ser um número inteiro entre 30 e 730 dias.',
        )
      }
      return String(days)
    },
  },
} as const satisfies Record<string, SettingDefinition>

export type SettingKey = keyof typeof SETTING_DEFINITIONS

export const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as SettingKey[]

export function isSettingKey(key: string): key is SettingKey {
  return key in SETTING_DEFINITIONS
}

function decode(raw: string | undefined, fallback: string | boolean) {
  if (raw === undefined) return fallback
  try {
    return JSON.parse(raw) as string | boolean
  } catch {
    return fallback
  }
}

/** Todas as definições permitidas, com valor por omissão quando ainda não gravadas. */
export async function getAllSettings() {
  const rows = await db.select().from(settings).where(inArray(settings.key, SETTING_KEYS))
  const stored = new Map(rows.map((row) => [row.key, row.valueJson]))
  return Object.fromEntries(
    SETTING_KEYS.map((key) => [key, decode(stored.get(key), SETTING_DEFINITIONS[key].default)]),
  ) as Record<SettingKey, string | boolean>
}

function canManageOpinionImage(user: AuthUser) {
  return user.roles.includes(ROLE_SLUGS.ADMIN) || user.roles.includes(ROLE_SLUGS.SUPERADMIN)
}

export async function getOpinionPromo() {
  const all = await getAllSettings()
  const mediaId = String(all['opinion.image_media_id'] || '')
  if (!mediaId) return { imageUrl: null as string | null, alt: 'Opiniões' }
  const [asset] = await db
    .select({ id: mediaAssets.id, altText: mediaAssets.altText, mimeType: mediaAssets.mimeType })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .limit(1)
  if (!asset || !asset.mimeType.startsWith('image/')) {
    return { imageUrl: null as string | null, alt: 'Opiniões' }
  }
  return {
    imageUrl: mediaPublicUrl(`/media/${asset.id}/card`),
    alt: asset.altText?.trim() || 'Opiniões',
  }
}

export async function setSetting(user: AuthUser, key: string, value: unknown) {
  requireAll(user, PERMISSIONS.SETTINGS_MANAGE)
  if (!isSettingKey(key)) {
    throw badRequest('INVALID_SETTING_KEY', `A definição «${key}» não é permitida.`)
  }
  if (key === 'opinion.image_media_id' && !canManageOpinionImage(user)) {
    throw forbidden('Apenas um administrador ou superadministrador pode alterar a imagem de opiniões.')
  }
  const parsed = SETTING_DEFINITIONS[key].parse(value)
  if (key === 'opinion.image_media_id' && parsed) {
    const [asset] = await db
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, String(parsed)))
      .limit(1)
    if (!asset || !asset.mimeType.startsWith('image/')) {
      throw badRequest('INVALID_SETTING', 'Escolha uma imagem da biblioteca.')
    }
  }
  const valueJson = JSON.stringify(parsed)
  await db
    .insert(settings)
    .values({ key, valueJson })
    .onDuplicateKeyUpdate({ set: { valueJson } })

  await writeAuditLog({
    actorUserId: user.id,
    action: 'settings.update',
    entityType: 'settings',
    meta: { key, value: parsed },
  })
  if (key === 'opinion.image_media_id') void invalidatePublicContent()
  return { key, value: parsed }
}
