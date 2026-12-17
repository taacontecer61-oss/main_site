import assert from 'node:assert/strict'
import { test } from 'node:test'
import { csrfTokenFor } from './csrf.js'

test('o token CSRF é estável para a mesma sessão e distinto entre sessões', () => {
  const a = csrfTokenFor('session-a')
  const b = csrfTokenFor('session-a')
  const c = csrfTokenFor('session-b')
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.ok(a.length >= 20)
})
