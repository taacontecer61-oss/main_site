import cluster from 'node:cluster'
import { constants } from 'node:fs'
import { access, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { env } from './config.js'
import { applyMigrations } from './db/apply-migrations.js'
import { pool } from './db/index.js'
import { recoverMediaFiles } from './lib/recover-media.js'
import { buildApp } from './app.js'
import { ensureRbacSynced } from './services/ensure-rbac.js'

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../drizzle')

async function ensureWritableMediaRoot() {
  try {
    await mkdir(env.mediaRoot, { recursive: true })
    await access(env.mediaRoot, constants.W_OK)
  } catch (error) {
    const fallback = resolve(dirname(fileURLToPath(import.meta.url)), '../storage/media')
    console.error('Directório de media persistente indisponível; a usar o da aplicação.', error)
    env.mediaRoot = fallback
    await mkdir(env.mediaRoot, { recursive: true })
  }
}

async function main(runJobs: boolean) {
  await applyMigrations(migrationsFolder)
  try {
    await ensureRbacSynced()
  } catch (error) {
    console.error('Falha ao sincronizar permissões RBAC', error)
  }
  await ensureWritableMediaRoot()
  const recovered = await recoverMediaFiles(env.mediaRoot).catch((error: unknown) => {
    console.error('Falha ao recuperar ficheiros de media', error)
    return 0
  })
  if (recovered > 0) {
    console.info(`Recuperados ${recovered} ficheiros de media para ${env.mediaRoot}`)
  }
  const app = await buildApp({ runJobs })

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'A encerrar…')
    await app.close()
    await pool.end()
    process.exit(0)
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))

  await app.listen({ host: env.HOST, port: env.PORT })
  app.log.info(`API Kwanza News em http://${env.HOST}:${env.PORT}`)
}

const workers = env.WEB_CONCURRENCY
if (workers > 1 && cluster.isPrimary) {
  for (let index = 0; index < workers; index += 1) cluster.fork()
  cluster.on('exit', () => {
    cluster.fork()
  })
} else {
  const runJobs = workers === 1 || cluster.worker?.id === 1
  main(runJobs).catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
