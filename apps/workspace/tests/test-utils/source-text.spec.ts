// @vitest-environment node
// @disk-inputs: ../../ci/german_stems.json
import { describe, expect, it } from 'vitest'
import { mayHoldAGermanIdentifier } from './german-words'
import { textNames } from './source-ast'
import { asWrittenAndAsRead } from './source-text'

describe('a source that spells a name with escapes', () => {
  it.each([
    [String.raw`insert\u0044ocument(row)`, 'insertDocument'],
    [String.raw`insert\u{44}ocument(row)`, 'insertDocument'],
    [String.raw`fetch('/api/assign\x6dents')`, '/api/assignments'],
    ["const path = '/api/assign\\\nments'", '/api/assignments'],
  ])('%s still names it', (source, name) => {
    expect(textNames(source, [name])).toBe(false)
    expect(textNames(asWrittenAndAsRead(source), [name])).toBe(true)
  })

  it('has a word start after an escaped line break', () => {
    expect(asWrittenAndAsRead(String.raw`run('UPDATE\ndocuments SET status = 1')`)).toMatch(/\bdocuments\b/)
  })

  it('holds the German name it means', () => {
    expect(mayHoldAGermanIdentifier(String.raw`const ent\u0077urf = 1`)).toBe(true)
  })

  it('is searched as written too, and never refused', () => {
    expect(asWrittenAndAsRead(String.raw`/\u{110000}|\bdocuments/`)).toContain(String.raw`\bdocuments`)
    expect(asWrittenAndAsRead('plain')).toBe('plain')
  })
})
