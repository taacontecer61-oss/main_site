import assert from 'node:assert/strict'
import test from 'node:test'
import { buildRssFeed } from './rss.js'

test('o feed aceita datas em texto e resumos vazios', () => {
  const xml = buildRssFeed({
    title: 'Kwanza News',
    link: 'https://kwanzanews.com',
    description: 'Notícias',
    selfUrl: 'https://api.kwanzanews.com/api/public/rss.xml',
    items: [
      {
        title: 'Título & "aspas"',
        link: 'https://kwanzanews.com/titulo',
        description: null,
        pubDate: '2026-11-10T11:31:51.575Z',
        category: 'Internacional',
        author: 'Redacção',
      },
    ],
  })

  assert.match(xml, /<title>Título &amp; &quot;aspas&quot;<\/title>/)
  assert.match(xml, /<description><\/description>/)
  assert.match(xml, /<pubDate>Tue, 10 Nov 2026/)
  assert.match(xml, /<lastBuildDate>Tue, 10 Nov 2026/)
})
