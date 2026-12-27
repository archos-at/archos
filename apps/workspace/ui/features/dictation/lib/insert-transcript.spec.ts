/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { insertTranscript } from './insert-transcript'

describe('insertTranscript', () => {
  test('appends with a space when there is no caret', () => {
    expect(insertTranscript('Hallo', 'the fire rating?', null)?.value).toBe('Hallo the fire rating?')
  })

  test('inserts at the caret, spaced from both neighbours', () => {
    const result = insertTranscript('Bitte prüfen.', 'das Stiegenhaus', { start: 5, end: 5 })
    expect(result?.value).toBe('Bitte das Stiegenhaus prüfen.')
    expect(result?.caret).toBe('Bitte das Stiegenhaus'.length)
  })

  test('never overwrites a selection: the transcript goes after it', () => {
    expect(insertTranscript('Alt Text', 'neu', { start: 0, end: 3 })?.value).toBe('Alt neu Text')
  })
})
