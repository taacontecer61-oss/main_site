/** Remove de HTML e do documento do editor as imagens de um ficheiro da biblioteca. */

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function stripMediaFromHtml(html: string, mediaId: string) {
  const src = `/media/${escapeRegExp(mediaId)}/`
  return html
    .replace(new RegExp(`<figure\\b[^>]*>[\\s\\S]*?${src}[\\s\\S]*?</figure>`, 'gi'), '')
    .replace(new RegExp(`<img\\b[^>]*${src}[^>]*>`, 'gi'), '')
}

function stripNode(node: unknown, mediaId: string): unknown {
  if (!node || typeof node !== 'object') return node
  const record = node as { type?: string; attrs?: { src?: string }; content?: unknown[] }
  if (
    record.type === 'image' &&
    typeof record.attrs?.src === 'string' &&
    record.attrs.src.includes(`/media/${mediaId}/`)
  ) {
    return null
  }
  if (!Array.isArray(record.content)) return record
  return {
    ...record,
    content: record.content
      .map((child) => stripNode(child, mediaId))
      .filter((child) => child != null),
  }
}

export function stripMediaFromJson(json: string, mediaId: string) {
  let doc: unknown
  try {
    doc = JSON.parse(json) as unknown
  } catch {
    return json
  }
  const next = stripNode(doc, mediaId)
  if (!next || typeof next !== 'object') {
    return JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })
  }
  return JSON.stringify(next)
}
