import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyMigrations } from './apply-migrations.js'
import { pool } from './index.js'

const root = dirname(fileURLToPath(import.meta.url))

async function main() {
  await applyMigrations(resolve(root, '../../drizzle'))
  console.log('Migrações aplicadas.')
  await pool.end()
}

main().catch(async (error) => {
  console.error(error)
  await pool.end()
  process.exit(1)
})
