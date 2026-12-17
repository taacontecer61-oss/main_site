import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import { env } from '../config.js'
import * as schema from './schema/index.js'

/**
 * mysql2 3.26+ recusa pedir a chave RSA do MySQL 8 (`caching_sha2_password`)
 * em TCP sem TLS. Em loopback o caminho é local; o resto do pool fica igual.
 */
function isLoopbackDatabaseHost(host: string) {
  const value = host.trim().toLowerCase()
  return value === 'localhost' || value === '127.0.0.1' || value === '::1' || value === '[::1]'
}

const pool = mysql.createPool({
  host: env.DATABASE_HOST,
  port: env.DATABASE_PORT,
  user: env.DATABASE_USER,
  password: env.DATABASE_PASSWORD,
  database: env.DATABASE_NAME,
  waitForConnections: true,
  connectionLimit: env.DATABASE_POOL_SIZE,
  maxIdle: 10,
  idleTimeout: 60_000,
  queueLimit: 100,
  connectTimeout: 10_000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  namedPlaceholders: true,
  timezone: 'Z',
  allowPublicKeyRetrieval: isLoopbackDatabaseHost(env.DATABASE_HOST),
})

export const db = drizzle(pool, { schema, mode: 'default' })
export type Db = typeof db
export type DbTx = Parameters<Parameters<Db['transaction']>[0]>[0]
export { pool }
