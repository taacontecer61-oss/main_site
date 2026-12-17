import type { Metadata } from 'sharp'

type SharpModule = typeof import('sharp')

let sharpModule: SharpModule | null | undefined

/** Carrega o sharp só quando faz falta. No alojamento antigo o binário nativo pode falhar. */
export async function loadSharp(): Promise<SharpModule | null> {
  if (sharpModule !== undefined) return sharpModule
  try {
    sharpModule = await import('sharp')
    return sharpModule
  } catch {
    sharpModule = null
    return null
  }
}

const FORMAT_MIME = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
} as const

export type ImageFormat = keyof typeof FORMAT_MIME

export const MAX_IMAGE_EDGE = 12_000
export const MAX_IMAGE_PIXELS = 40_000_000

export class ImageReject extends Error {
  code: 'INVALID_IMAGE' | 'IMAGE_DIMENSIONS'

  constructor(code: 'INVALID_IMAGE' | 'IMAGE_DIMENSIONS') {
    super(code)
    this.name = 'ImageReject'
    this.code = code
  }
}

/** Confirma o formato pelos bytes, não pelo Content-Type declarado pelo cliente. */
export async function inspectImage(buffer: Buffer) {
  const loaded = await loadSharp()
  if (!loaded) return inspectImageHeader(buffer)

  let meta: Metadata
  try {
    meta = await loaded.default(buffer, {
      limitInputPixels: MAX_IMAGE_PIXELS,
      failOn: 'error',
      animated: false,
    }).metadata()
  } catch {
    throw new ImageReject('INVALID_IMAGE')
  }

  const format = meta.format
  if (!format || !(format in FORMAT_MIME)) throw new ImageReject('INVALID_IMAGE')

  const width = meta.width ?? 0
  const height = meta.height ?? 0
  if (width < 1 || height < 1 || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE) {
    throw new ImageReject('IMAGE_DIMENSIONS')
  }
  if (width * height > MAX_IMAGE_PIXELS) throw new ImageReject('IMAGE_DIMENSIONS')

  return {
    format: format as ImageFormat,
    mime: FORMAT_MIME[format as ImageFormat],
    width,
    height,
  }
}

function accepted(format: ImageFormat, width: number, height: number) {
  if (width < 1 || height < 1 || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE) {
    throw new ImageReject('IMAGE_DIMENSIONS')
  }
  if (width * height > MAX_IMAGE_PIXELS) throw new ImageReject('IMAGE_DIMENSIONS')
  return { format, mime: FORMAT_MIME[format], width, height }
}

/** Lê largura e altura do cabeçalho quando o sharp nativo não pode ser carregado. */
function inspectImageHeader(buffer: Buffer) {
  const png =
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer.toString('ascii', 1, 4) === 'PNG'
  if (png) return accepted('png', buffer.readUInt32BE(16), buffer.readUInt32BE(20))

  const gif = buffer.toString('ascii', 0, 6)
  if ((gif === 'GIF87a' || gif === 'GIF89a') && buffer.length >= 10) {
    return accepted('gif', buffer.readUInt16LE(6), buffer.readUInt16LE(8))
  }

  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('ascii', 12, 16)
    if (chunk === 'VP8X' && buffer.length >= 30) {
      return accepted('webp', 1 + buffer.readUIntLE(24, 3), 1 + buffer.readUIntLE(27, 3))
    }
    if (chunk === 'VP8 ' && buffer.length >= 30 && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
      return accepted('webp', buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff)
    }
    if (chunk === 'VP8L' && buffer.length >= 25 && buffer[20] === 0x2f) {
      const bits = buffer.readUInt32LE(21)
      return accepted('webp', (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
    }
  }

  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) break
      const marker = buffer[offset + 1]
      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2
        continue
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2
        continue
      }
      const size = buffer.readUInt16BE(offset + 2)
      if (size < 2 || offset + 2 + size > buffer.length) break
      const sof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      if (sof) return accepted('jpeg', buffer.readUInt16BE(offset + 7), buffer.readUInt16BE(offset + 5))
      offset += 2 + size
    }
  }

  throw new ImageReject('INVALID_IMAGE')
}

export function extensionForFormat(format: ImageFormat) {
  switch (format) {
    case 'jpeg':
      return '.jpg'
    case 'png':
      return '.png'
    case 'webp':
      return '.webp'
    case 'gif':
      return '.gif'
  }
}
