// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createDraftedAnnotation } from '@/lib/annotations/answer-annotation-client'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { answerRefusalOf, answerSetBy, peopleToMention } from './answer-draft-rules'

const people = [
  { personId: 'user-1', name: 'Anna' },
  { personId: 'guest_42', name: 'Gast vom Bauherrn' },
]

describe('a draft set from an answer', () => {
  it('offers no guest to mention, since the answer shares with no one apart; a plain draft still does', () => {
    expect(peopleToMention(people, true).map((person) => person.personId)).toEqual(['user-1'])
    expect(peopleToMention(people, false)).toHaveLength(2)
  })

  it('is refused before it is sent when it would share with someone, instead of dropping the share', async () => {
    let sent = 0
    const run = async () => {
      sent += 1
      return { ok: true, status: 200, json: async () => ({}) } as Response
    }
    const answer = { conversationId: 'conv-1', messageId: 'msg-1', versionId: null }
    const mark = { page: 1, shape: 'point' as const, x: 0.5, y: 0.5, kind: 'defect' as const, body: 'Die Tür.', sharedWith: ['guest_42'] }

    await expect(createDraftedAnnotation('doc-1', { ...mark, answer }, { run })).rejects.toThrow('shares with no one apart')
    expect(sent).toBe(0)
  })

  it('sends the words of a text it stands on, and a place on a sheet otherwise', async () => {
    const sent: Record<string, unknown>[] = []
    const run = async (_path: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      return { ok: false, status: 500, json: async () => ({}) } as Response
    }
    const answer = { conversationId: 'conv-1', messageId: 'msg-1', versionId: null }
    const mark = { page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null, kind: 'defect' as const, body: 'Die Tür.' }
    const passage = { exact: 'Die Tür ist breit', prefix: '', suffix: '.' }

    await createDraftedAnnotation('doc-1', { ...mark, passage, answer }, { run }).catch(() => undefined)
    await createDraftedAnnotation('doc-1', { ...mark, answer }, { run }).catch(() => undefined)

    expect(sent[0]).toMatchObject({ passage })
    expect(sent[0]).not.toHaveProperty('place')
    expect(sent[1]).toMatchObject({ place: { page: 1, shape: 'point', x: 0.5, y: 0.5 } })
    expect(sent[1]).not.toHaveProperty('passage')
  })

  it('reads the number a 409 already_set names, so the answer says which annotation it already is', () => {
    const conflict = new AnnotationRequestError(409, 'CONFLICT', 'already', 'already_set', { reason: 'already_set', annotationId: 'a9', number: 7 })
    expect(answerSetBy(conflict)).toEqual({ id: 'a9', number: 7 })
    expect(answerRefusalOf(conflict)).toBe('review.answerDraft.alreadySet')
    expect(answerSetBy(new AnnotationRequestError(409, 'CONFLICT', 'moved', 'version_changed', { reason: 'version_changed' }))).toBeNull()
  })
})
