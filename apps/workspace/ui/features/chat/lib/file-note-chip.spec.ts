/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { FILE_NOTE_MIN_CHARS, offersFileNote } from './file-note-chip'
import { ANSWER_KINDS, type AnswerKind } from '@/lib/conversations/message-answer-meta'

const long = 'x'.repeat(FILE_NOTE_MIN_CHARS + 1)

describe('offersFileNote', () => {
  test('a long walkthrough in a project earns the chip', () => {
    expect(offersFileNote({ kind: 'walkthrough', projectId: 'p1', body: long })).toBe(true)
  })

  test('every other answer kind is silent', () => {
    const offered = (ANSWER_KINDS as readonly AnswerKind[]).filter((kind) =>
      offersFileNote({ kind, projectId: 'p1', body: long })
    )
    expect(offered).toEqual(['walkthrough', 'ruling'])
  })

  test('outside a project there is nowhere to file it', () => {
    expect(offersFileNote({ kind: 'ruling', projectId: null, body: long })).toBe(false)
    expect(offersFileNote({ kind: 'ruling', body: long })).toBe(false)
  })
})
