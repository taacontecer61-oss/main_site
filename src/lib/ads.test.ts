import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clickThroughRate,
  dimensionsMismatch,
  displayStatus,
  isBotUserAgent,
  normalizeDestinationUrl,
  orderAdCategories,
  pickUniqueInfeedAds,
  rangesOverlap,
} from './ads.js'

test('aceita URL https e caminho interno', () => {
  assert.equal(normalizeDestinationUrl('https://exemplo.ao/campanha'), 'https://exemplo.ao/campanha')
  assert.equal(normalizeDestinationUrl('/publicidade'), '/publicidade')
})

test('rejeita destinos em http simples', () => {
  assert.equal(normalizeDestinationUrl('http://exemplo.ao/campanha'), null)
})

test('rejeita javascript: e esquemas perigosos', () => {
  assert.equal(normalizeDestinationUrl('javascript:alert(1)'), null)
  assert.equal(normalizeDestinationUrl('data:text/html,hi'), null)
  assert.equal(normalizeDestinationUrl('//evil.example'), null)
})

test('calcula o estado de exibição a partir das datas', () => {
  const now = new Date('2026-12-16T12:00:00.000Z')
  assert.equal(
    displayStatus({
      status: 'active',
      startsAt: new Date('2026-12-17T00:00:00.000Z'),
      endsAt: new Date('2026-12-20T00:00:00.000Z'),
      now,
    }),
    'scheduled',
  )
  assert.equal(
    displayStatus({
      status: 'active',
      startsAt: new Date('2026-12-01T00:00:00.000Z'),
      endsAt: new Date('2026-12-10T00:00:00.000Z'),
      now,
    }),
    'expired',
  )
  assert.equal(
    displayStatus({
      status: 'paused',
      startsAt: new Date('2026-12-01T00:00:00.000Z'),
      endsAt: new Date('2026-12-30T00:00:00.000Z'),
      now,
    }),
    'paused',
  )
})

test('CTR em percentagem com duas casas', () => {
  assert.equal(clickThroughRate(830, 12500), 6.64)
  assert.equal(clickThroughRate(10, 0), 0)
})

test('detecta agentes automatizados e dimensões fora da recomendação', () => {
  assert.equal(isBotUserAgent('Mozilla/5.0'), false)
  assert.equal(isBotUserAgent('Googlebot/2.1'), true)
  assert.equal(dimensionsMismatch(970, 250, 970, 250), false)
  assert.equal(dimensionsMismatch(400, 400, 970, 250), true)
})

test('sobreposição de períodos de campanha', () => {
  assert.equal(
    rangesOverlap(
      new Date('2026-12-01T00:00:00.000Z'),
      new Date('2026-12-10T00:00:00.000Z'),
      new Date('2026-12-09T00:00:00.000Z'),
      new Date('2026-12-20T00:00:00.000Z'),
    ),
    true,
  )
  assert.equal(
    rangesOverlap(
      new Date('2026-12-01T00:00:00.000Z'),
      new Date('2026-12-10T00:00:00.000Z'),
      new Date('2026-12-10T00:00:00.000Z'),
      new Date('2026-12-20T00:00:00.000Z'),
    ),
    false,
  )
})

test('publicidade entre categorias nunca se repete', () => {
  const picked = pickUniqueInfeedAds([
    { id: 'a', afterCategorySlug: 'angola' },
    { id: 'a', afterCategorySlug: 'politica' },
    { id: 'b', afterCategorySlug: 'angola' },
    { id: 'c', afterCategorySlug: 'economia' },
    { id: 'd', afterCategorySlug: null },
  ])
  assert.deepEqual(
    picked.map((item) => item.id),
    ['a', 'c'],
  )
  assert.deepEqual(
    orderAdCategories([{ slug: 'politica' }, { slug: 'angola' }, { slug: 'economia' }]).map((item) => item.slug),
    ['angola', 'politica', 'economia'],
  )
})
