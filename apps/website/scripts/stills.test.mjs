import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { STAMP, stillsSource } from './stills-source.mjs'

test('the still pictures show the scenes as they are now', () => {
  assert.equal(JSON.parse(readFileSync(STAMP, 'utf8')).source, stillsSource(), 'a picture changed: run `bun run stills` and commit the new stills')
})
