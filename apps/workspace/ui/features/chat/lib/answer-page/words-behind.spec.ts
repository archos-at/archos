// @disk-inputs: ../../packages/agent/tests/fixtures/words_behind.json
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { wordsBehind } from './words-behind'

const BEHIND = JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'packages', 'agent', 'tests', 'fixtures', 'words_behind.json'), 'utf8')) as Array<{
  is: string
  claim: string
  passage: string
  quote: string | null
}>

describe('the words behind a claim, as the in-product agent picks them too', () => {
  it.each(BEHIND)('are $is', ({ claim, passage, quote }) => {
    expect(wordsBehind(claim, passage)).toBe(quote)
  })
})
