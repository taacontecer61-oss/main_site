/**
 * Insere 6 artigos publicados de simulação em cada categoria activa.
 * Idempotente: slugs `sim-{categoria}-{01..06}` já existentes são ignorados.
 * Os textos ficam com noindex, fora do RSS e do sitemap.
 */
import { and, count, eq, isNull } from 'drizzle-orm'
import { db, pool } from '../src/db/index.js'
import { articles, categories, users } from '../src/db/schema/index.js'
import { env } from '../src/config.js'
import { newId } from '../src/lib/ids.js'
import { FEATURED_HOME_LIMIT, SECONDARY_HOME_LIMIT } from '../src/lib/homepage-slots.js'
import { readingTimeFromHtml } from '../src/lib/sanitize.js'

const PER_CATEGORY = 6
const NOTE =
  'Nota: este texto é conteúdo de simulação para testes do portal. Não constitui reportagem factual.'
const SOURCE =
  'Conteúdo gerado apenas para simulação editorial. Não representa factos verificados.'

const TITLES: Record<string, string[]> = {
  politica: [
    'Assembleia analisa calendário legislativo em cenário de teste',
    'Executivo apresenta balanço institucional de simulação',
    'Diálogo político regional entra em ronda fictícia',
    'Reforma administrativa avança em províncias de teste',
    'Grupos parlamentares debatem governação local simulada',
    'Conselho de ministros fecha agenda de simulação',
  ],
  economia: [
    'Projecção de crescimento entra em cenário de teste',
    'Exportações não petrolíferas figuram num balanço simulado',
    'Banco central acompanha inflação em exercício fictício',
    'Investimento privado aparece no relatório de simulação',
    'PME acedem a linha de crédito criada para teste',
    'Mercado cambial estabiliza num exercício editorial',
  ],
  sociedade: [
    'Municípios testam programa de inclusão social',
    'Escolas alargam formação técnica em cenário de teste',
    'Unidades de saúde reforçam cobertura simulada',
    'Comunidades organizam mutirão de serviços de teste',
    'Jovens entram em programa de emprego fictício',
    'Campanha de literacia percorre bairros de simulação',
  ],
  internacional: [
    'CPLP debate cooperação num exercício de simulação',
    'Fórum africano discute energia em cenário de teste',
    'Parceiros regionais alinham agenda diplomática fictícia',
    'Mercados africanos seguem matérias-primas simuladas',
    'Cimeira continental aborda segurança alimentar de teste',
    'Diáspora acompanha iniciativa cultural de simulação',
  ],
  desporto: [
    'Girabola entra numa jornada decisiva de simulação',
    'Selecção prepara estágio em cenário de teste',
    'Basquetebol disputa a fase final fictícia',
    'Atletismo nacional soma marcas num meeting simulado',
    'Andebol feminino prepara a taça de teste',
    'Juvenis de futebol iniciam torneio de simulação',
  ],
  cultura: [
    'Festival urbano celebra a identidade em simulação',
    'Literatura angolana ganha tradução num cenário de teste',
    'Museu abre exposição de património fictício',
    'Dança tradicional ocupa o palco num ciclo simulado',
    'Arquivo sonoro recupera gravações de teste',
    'Bienal de artes reúne criadores num exercício',
  ],
  entretenimento: [
    'Cinema angolano estreia filme de simulação',
    'Concertos ao ar livre regressam em cenário de teste',
    'Série filmada em Luanda estreia numa plataforma fictícia',
    'Prémios da música anunciam nomeados de simulação',
    'Teatro independente estreia peça de teste',
    'Festival de humor ocupa salas num fim-de-semana simulado',
  ],
  tecnologia: [
    'Startups testam pagamentos digitais em simulação',
    'Rede móvel alarga cobertura num cenário de teste',
    'Escolas experimentam inteligência artificial fictícia',
    'Centro de dados regional entra em fase de simulação',
    'Aplicação pública simplifica serviços num exercício',
    'Cibersegurança ganha programa de formação de teste',
  ],
  angola: [
    'Províncias acompanham a actualidade nacional de simulação',
    'Capital regista movimento urbano num dia de teste',
    'Interior recebe investimento comunitário fictício',
    'Litoral prepara a época balnear em cenário simulado',
    'Malanje acolhe feira provincial de teste',
    'Huíla destaca produção agrícola num exercício',
  ],
}

const DETAILS: Record<string, { location: string; points: string[] }> = {
  politica: {
    location: 'Luanda',
    points: [
      'Calendário institucional usado só neste teste',
      'Diálogo entre órgãos criado para a simulação',
      'Efeito fictício sobre serviços públicos',
    ],
  },
  economia: {
    location: 'Luanda',
    points: [
      'Indicadores económicos inventados para o teste',
      'Balanço comercial sem dados reais',
      'Cenário de investimento apenas ilustrativo',
    ],
  },
  sociedade: {
    location: 'Luanda',
    points: [
      'Programa comunitário inexistente fora desta simulação',
      'Cobertura de serviços descrita de forma fictícia',
      'Público e metas criados para ensaio editorial',
    ],
  },
  internacional: {
    location: 'Adis Abeba',
    points: [
      'Agenda diplomática montada para o teste',
      'Parceiros e cimeiras sem correspondência factual',
      'Conclusões apresentadas só como exercício',
    ],
  },
  desporto: {
    location: 'Luanda',
    points: [
      'Jornada e resultados inventados',
      'Convocatórias sem atletas reais associados',
      'Classificação usada apenas na simulação',
    ],
  },
  cultura: {
    location: 'Luanda',
    points: [
      'Programação cultural fictícia',
      'Obras e exposições criadas para o teste',
      'Datas de estreia sem calendário real',
    ],
  },
  entretenimento: {
    location: 'Luanda',
    points: [
      'Estreias e nomeações de simulação',
      'Elenco e salas descritos de forma fictícia',
      'Bilheteira sem números verificados',
    ],
  },
  tecnologia: {
    location: 'Luanda',
    points: [
      'Produto digital que existe só neste teste',
      'Cobertura de rede descrita de forma ilustrativa',
      'Métricas de utilização inventadas',
    ],
  },
  angola: {
    location: 'Angola',
    points: [
      'Acontecimento nacional criado para ensaio',
      'Províncias e números sem base factual',
      'Relato preparado para testar a secção',
    ],
  },
}

type TextNode = { type: 'text'; text: string; marks?: Array<{ type: string }> }
type Block = Record<string, unknown>

function text(value: string, italic = false): TextNode {
  return italic ? { type: 'text', text: value, marks: [{ type: 'italic' }] } : { type: 'text', text: value }
}

function paragraph(value: string, italic = false): Block {
  return { type: 'paragraph', content: [text(value, italic)] }
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function documentFor(categoryName: string, title: string, summary: string, location: string, points: string[]) {
  const lead = summary.replace(/ Conteúdo de simulação\.$/, '')
  const context = `Este exercício da secção ${categoryName} serve para testar listagens, a página do artigo e a navegação. O título «${title}» não descreve um acontecimento verificado.`
  const place = `Localização indicada para o teste: ${location}. Nomes, datas e números deste texto são fictícios.`
  const quote = 'Citação de simulação, incluída apenas para testar o destaque no corpo do artigo.'

  const doc = {
    type: 'doc',
    content: [
      paragraph(NOTE, true),
      paragraph(lead),
      { type: 'heading', attrs: { level: 2 }, content: [text('O que este cenário ilustra')] },
      paragraph(context),
      {
        type: 'bulletList',
        content: points.map((item) => ({
          type: 'listItem',
          content: [paragraph(item)],
        })),
      },
      { type: 'blockquote', content: [paragraph(quote)] },
      { type: 'heading', attrs: { level: 2 }, content: [text('Contexto do teste')] },
      paragraph(place),
    ],
  }

  const html = [
    `<p><em>${escapeHtml(NOTE)}</em></p>`,
    `<p>${escapeHtml(lead)}</p>`,
    `<h2>O que este cenário ilustra</h2>`,
    `<p>${escapeHtml(context)}</p>`,
    `<ul>${points.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
    `<blockquote><p>${escapeHtml(quote)}</p></blockquote>`,
    `<h2>Contexto do teste</h2>`,
    `<p>${escapeHtml(place)}</p>`,
  ].join('')

  return { contentJson: JSON.stringify(doc), contentHtml: html }
}

function titlesFor(slug: string, name: string) {
  const listed = TITLES[slug]
  if (listed && listed.length >= PER_CATEGORY) return listed.slice(0, PER_CATEGORY)
  return Array.from({ length: PER_CATEGORY }, (_, index) => `${name}: cenário de simulação ${index + 1}`)
}

function detailsFor(slug: string, name: string) {
  return (
    DETAILS[slug] ?? {
      location: 'Luanda',
      points: [
        `Primeiro ponto de teste da secção ${name}`,
        `Segundo ponto de teste da secção ${name}`,
        `Terceiro ponto de teste da secção ${name}`,
      ],
    }
  )
}

async function main() {
  const [author] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.email, env.SEED_ADMIN_EMAIL.toLowerCase()))
    .limit(1)

  const cats = await db
    .select({
      id: categories.id,
      slug: categories.slug,
      name: categories.name,
    })
    .from(categories)
    .where(eq(categories.isActive, true))
    .orderBy(categories.sortOrder)

  if (!cats.length) {
    console.log('Nenhuma categoria activa. Nada a inserir.')
    return
  }

  const existing = await db
    .select({ slug: articles.slug })
    .from(articles)
    .where(isNull(articles.deletedAt))
  const existingSlugs = new Set(existing.map((row) => row.slug))

  const [featuredRow] = await db
    .select({ total: count() })
    .from(articles)
    .where(and(eq(articles.featured, true), isNull(articles.deletedAt)))
  const [highlightRow] = await db
    .select({ total: count() })
    .from(articles)
    .where(and(eq(articles.highlight, true), isNull(articles.deletedAt)))

  let featuredLeft = Math.max(0, FEATURED_HOME_LIMIT - Number(featuredRow?.total ?? 0))
  let highlightLeft = Math.max(0, SECONDARY_HOME_LIMIT - Number(highlightRow?.total ?? 0))

  const base = Date.parse('2026-12-16T08:00:00.000Z')
  let created = 0
  let skipped = 0

  for (const [categoryIndex, category] of cats.entries()) {
    const titles = titlesFor(category.slug, category.name)
    const details = detailsFor(category.slug, category.name)

    for (let index = 0; index < PER_CATEGORY; index += 1) {
      const slug = `sim-${category.slug}-${String(index + 1).padStart(2, '0')}`
      if (existingSlugs.has(slug)) {
        skipped += 1
        continue
      }

      const title = titles[index]!
      const summary = `${title}. Conteúdo de simulação.`
      const subtitle = `Exercício de teste na secção ${category.name}`
      const { contentJson, contentHtml } = documentFor(
        category.name,
        title,
        summary,
        details.location,
        details.points,
      )
      const featured = index === 0 && featuredLeft > 0
      const highlight = index === 1 && highlightLeft > 0
      if (featured) featuredLeft -= 1
      if (highlight) highlightLeft -= 1

      const publishedAt = new Date(base - (index * cats.length + categoryIndex) * 40 * 60 * 1000)

      await db.insert(articles).values({
        id: newId(),
        slug,
        title,
        subtitle,
        summary,
        contentJson,
        contentHtml,
        status: 'published',
        categoryId: category.id,
        authorUserId: author?.id ?? null,
        authorName: author?.name ?? 'Redacção',
        editorUserId: author?.id ?? null,
        publishedByUserId: author?.id ?? null,
        readingTimeMinutes: readingTimeFromHtml(contentHtml),
        featured,
        highlight,
        seoTitle: `${title} | Kwanza News`,
        seoDescription: summary.slice(0, 320),
        noindex: true,
        credits: 'Redacção — simulação editorial',
        sources: SOURCE,
        location: details.location,
        publishedAt,
        createdByUserId: author?.id ?? null,
        updatedByUserId: author?.id ?? null,
      })
      created += 1
    }
  }

  const totals = await db
    .select({
      slug: categories.slug,
      name: categories.name,
      total: count(articles.id),
    })
    .from(categories)
    .leftJoin(articles, and(eq(articles.categoryId, categories.id), isNull(articles.deletedAt)))
    .where(eq(categories.isActive, true))
    .groupBy(categories.id, categories.slug, categories.name)
    .orderBy(categories.sortOrder)

  console.log(`Criados: ${created}. Já existiam: ${skipped}.`)
  for (const row of totals) {
    console.log(`${row.name}: ${row.total}`)
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end()
  })
