import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitizeArticleHtml } from './sanitize.js'
import { serializeJsonLd } from './safe-url.js'

test('remove javascript e URLs protocol-relative do HTML do artigo', () => {
  const html = sanitizeArticleHtml(
    '<p><a href="javascript:alert(1)">x</a><img src="//evil.example/x.png" /><a href="https://exemplo.ao">ok</a></p>',
  )
  assert.equal(html.includes('javascript:'), false)
  assert.equal(html.includes('//evil.example'), false)
  assert.equal(html.includes('https://exemplo.ao'), true)
})

test('imagens de artigo só aceitam HTTPS ou caminho relativo', () => {
  const html = sanitizeArticleHtml(
    '<p><img src="http://cdn.exemplo.ao/a.jpg" alt="a" /><img src="https://cdn.exemplo.ao/b.jpg" alt="b" /><img src="/media/11111111-1111-4111-8111-111111111111/card" alt="c" /></p>',
  )
  assert.equal(html.includes('http://cdn.exemplo.ao'), false)
  assert.equal(html.includes('https://cdn.exemplo.ao/b.jpg'), true)
  assert.equal(html.includes('/media/11111111-1111-4111-8111-111111111111/card'), true)
})

test('JSON-LD escapa o fecho de script', () => {
  const serialized = serializeJsonLd({ headline: '</script><script>alert(1)</script>' })
  assert.equal(serialized.includes('</script>'), false)
  assert.equal(serialized.includes('\\u003c/script\\u003e'), true)
})
