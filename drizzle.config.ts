import { defineConfig } from 'drizzle-kit'
import { config as loadEnv } from 'dotenv'

loadEnv({ path: '.env' })

function isLoopbackDatabaseHost(host: string) {
  const value = host.trim().toLowerCase()
  return value === 'localhost' || value === '127.0.0.1' || value === '::1' || value === '[::1]'
}

const host = process.env.DATABASE_HOST ?? '127.0.0.1'
const port = process.env.DATABASE_PORT ?? '3306'
const user = process.env.DATABASE_USER ?? 'kwanza'
const password = process.env.DATABASE_PASSWORD ?? ''
const database = process.env.DATABASE_NAME ?? 'kwanza_news'
const query = isLoopbackDatabaseHost(host) ? '?allowPublicKeyRetrieval=true' : ''

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'mysql',
  dbCredentials: {
    url: `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}${query}`,
  },
})
