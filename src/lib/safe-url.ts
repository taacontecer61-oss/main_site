const MEDIA_PATH = /^\/media\/[0-9a-fA-F-]{36}\/(?:original|thumb|card|hero)$/

/** URL https ou caminho interno de multimédia. Rejeita javascript:, data: e URLs protocol-relative. */
export function isSafeAssetUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 500) return false
  if (MEDIA_PATH.test(trimmed)) return true
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return !/[\s<>"]/.test(trimmed)
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    return true
  } catch {
    return false
  }
}

/** Destino de navegação: caminho interno ou http(s) sem credenciais. */
export function isSafeNavigationUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return !/[\s<>"]/.test(trimmed)
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    if (parsed.username || parsed.password) return false
    return true
  } catch {
    return false
  }
}

export function serializeJsonLd(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}
