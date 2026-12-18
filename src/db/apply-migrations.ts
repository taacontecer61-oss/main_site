import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { RowDataPacket } from 'mysql2'
import { pool } from './index.js'

type Journal = {
  entries: { tag: string; when: number }[]
}

/**
 * O migrador do Drizzle cria `__drizzle_migrations` com `id serial primary key`.
 * No MySQL da Hostinger esse tipo falha e a API encerra no arranque.
 * A tabela e o registo das migrações ficam iguais; só o id é compatível.
 */
export async function applyMigrations(migrationsFolder: string) {
  const journal = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8')) as Journal

  await pool.query(`
    create table if not exists \`__drizzle_migrations\` (
      \`id\` bigint unsigned not null auto_increment primary key,
      \`hash\` text not null,
      \`created_at\` bigint
    )
  `)

  const [rows] = await pool.query<RowDataPacket[]>(
    'select `created_at` from `__drizzle_migrations` order by `created_at` desc limit 1',
  )
  const lastCreatedAt = rows[0] ? Number(rows[0].created_at) : null

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    for (const entry of journal.entries) {
      if (lastCreatedAt !== null && lastCreatedAt >= entry.when) continue
      const query = readFileSync(`${migrationsFolder}/${entry.tag}.sql`, 'utf8')
      const hash = createHash('sha256').update(query).digest('hex')
      for (const statement of query.split('--> statement-breakpoint')) {
        const sqlText = statement.trim()
        if (!sqlText) continue
        await connection.query(sqlText)
      }
      await connection.query(
        'insert into `__drizzle_migrations` (`hash`, `created_at`) values (?, ?)',
        [hash, entry.when],
      )
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    const sqlMessage =
      error && typeof error === 'object' && 'sqlMessage' in error
        ? String(error.sqlMessage)
        : error instanceof Error
          ? error.message
          : String(error)
    console.error('Falha ao aplicar migrações:', sqlMessage)
    throw error
  } finally {
    connection.release()
  }
}
