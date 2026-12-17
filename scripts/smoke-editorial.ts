/**
 * Smoke test: login, dashboard e lista pública de artigos.
 * Requer API a correr e base migrada/seeded.
 */
import { env } from '../src/config.js'

const base = `http://127.0.0.1:${env.PORT}`

async function main() {
  const loginRes = await fetch(`${base}/api/admin/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: env.SEED_ADMIN_EMAIL,
      password: env.SEED_ADMIN_PASSWORD,
    }),
  })
  if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`)
  const cookie = loginRes.headers.getSetCookie?.()[0]?.split(';')[0]
    || loginRes.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Sem cookie de sessão')

  const auth = { cookie }

  const dash = await fetch(`${base}/api/admin/dashboard`, { headers: auth }).then((r) => r.json())
  if (typeof dash.totals?.published !== 'number') throw new Error('Dashboard inválido')

  const articles = await fetch(`${base}/api/public/articles`).then((r) => r.json())
  if (!Array.isArray(articles.items)) throw new Error('Lista pública de artigos inválida')

  console.log('SMOKE OK', {
    publishedArticles: articles.total ?? articles.items.length,
    dashboardPublished: dash.totals.published,
  })
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
