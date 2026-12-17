import { cp, mkdir, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Cada deploy da Hostinger cria uma pasta nova em hbuilds/versions.
 * As imagens ficavam lá dentro e desapareciam no deploy seguinte.
 * Copia para o directório persistente só os ficheiros que ainda não existem.
 */
export async function recoverMediaFiles(targetRoot: string): Promise<number> {
  const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const sources = new Set<string>([
    resolve(appRoot, 'storage/media'),
    resolve(homedir(), 'kwanza-news-media'),
  ])

  const marker = `${sep}hbuilds${sep}versions${sep}`
  const markerAt = appRoot.lastIndexOf(marker)
  if (markerAt !== -1) {
    const versionsDir = appRoot.slice(0, markerAt) + `${sep}hbuilds${sep}versions`
    const domainDir = appRoot.slice(0, markerAt)
    sources.add(resolve(domainDir, '../public_html/api/storage/media'))
    try {
      const versions = await readdir(versionsDir, { withFileTypes: true })
      for (const version of versions) {
        if (!version.isDirectory()) continue
        sources.add(join(versionsDir, version.name, 'nodejs', 'storage', 'media'))
      }
    } catch {
      // A pasta de versões pode não existir fora da Hostinger.
    }
  }

  let copied = 0
  for (const source of sources) {
    if (resolve(source) === resolve(targetRoot)) continue
    copied += await copyMissing(source, targetRoot)
  }
  return copied
}

async function copyMissing(source: string, target: string): Promise<number> {
  let entries
  try {
    entries = await readdir(source, { withFileTypes: true })
  } catch {
    return 0
  }

  let copied = 0
  for (const entry of entries) {
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    if (entry.isDirectory()) {
      copied += await copyMissing(from, to)
      continue
    }
    if (!entry.isFile()) continue
    try {
      await stat(to)
    } catch {
      await mkdir(dirname(to), { recursive: true })
      await cp(from, to)
      copied += 1
    }
  }
  return copied
}
