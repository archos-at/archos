/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { passageIdsIn } from './passage-ids'

describe('the passage ids in a text', () => {
  it.each([
    ['Punkt 6. [S45]', ['[S45]']],
    ['a [S38] [S45], b [s3, S5] und c [S3–S5]', ['[S38]', '[S45]', '[s3, S5]', '[S3–S5]']],
    ['a [^S4] und b [S4, S. 12] und c [S4, Punkt 3.1]', ['[^S4]', '[S4, S. 12]', '[S4, Punkt 3.1]']],
  ])('are found as an answer cites them: %s', (text, ids) => {
    expect(passageIdsIn(text)).toEqual(ids)
  })

  it.each(['`[S45]`', '```\n[S45]\n```', '[S45](https://example.org)', '\\[S45\\]', '[Stiege 4]', '[S4 oder mehr]', 'S45'])('are none in %s', (text) => {
    expect(passageIdsIn(text)).toEqual([])
  })
})
