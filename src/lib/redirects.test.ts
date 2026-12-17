import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeTarget } from '../services/redirects.js'
import { isSafeAssetUrl } from './safe-url.js'

test('redireccionamento interno aceita caminho próprio e rejeita destinos abertos', () => {
  assert.equal(normalizeTarget('/politica'), '/politica')
  assert.throws(() => normalizeTarget('//evil.example'))
  assert.throws(() => normalizeTarget('/\\evil.example'))
  assert.throws(() => normalizeTarget('https://evil.example/phish'))
  assert.throws(() => normalizeTarget('http://localhost:5173/'))
})

test('URL de media rejeita barra invertida e HTTP', () => {
  assert.equal(isSafeAssetUrl('/media/11111111-1111-4111-8111-111111111111/card'), true)
  assert.equal(isSafeAssetUrl('https://cdn.exemplo.ao/foto.jpg'), true)
  assert.equal(isSafeAssetUrl('http://cdn.exemplo.ao/foto.jpg'), false)
  assert.equal(isSafeAssetUrl('/\\evil.example/x.jpg'), false)
  assert.equal(isSafeAssetUrl('javascript:alert(1)'), false)
})
