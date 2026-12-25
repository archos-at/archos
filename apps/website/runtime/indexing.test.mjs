import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isCopyOfSite } from './indexing.mjs'

const SITE = 'https://example.org'

test('a stage below the site is a copy, with or without a port', () => {
  assert.equal(isCopyOfSite('dev.example.org', SITE), true)
  assert.equal(isCopyOfSite('DEV.example.org:443', SITE), true)
})

test('the site itself stays in search', () => {
  assert.equal(isCopyOfSite('example.org', SITE), false)
  assert.equal(isCopyOfSite('example.org:443', `${SITE}/`), false)
})

test('an address that only looks alike, an inner name or a missing setting hides nothing', () => {
  assert.equal(isCopyOfSite('notexample.org', SITE), false)
  assert.equal(isCopyOfSite('website:4321', SITE), false)
  assert.equal(isCopyOfSite(undefined, SITE), false)
  assert.equal(isCopyOfSite('dev.example.org', undefined), false)
  assert.equal(isCopyOfSite('dev.example.org', 'example'), false)
})
