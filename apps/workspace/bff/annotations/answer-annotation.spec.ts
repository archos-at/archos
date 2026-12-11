/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ findMessageInConversation: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/citations/style', () => ({ citationStylesFor: vi.fn(async () => null) }))
vi.mock('./service', () => ({ createAnnotation: vi.fn(async () => ({ annotation: { id: 'a1', number: 4 } })) }))

import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findMessageInConversation } from '@/lib/conversations/repository'
import type { Document } from '@/lib/db/schema/documents'
import type { Message } from '@/lib/db/schema/messages'
import { getAccessibleDocument } from '@/lib/documents/access'
import { requireResourceAccess } from '@/lib/sharing/access'
import {
  ANSWER_ORIGIN,
  answerAnnotationDraft,
  answerPoint,
  answerSources,
  firstAnswerPlace,
  setAnswerAsAnnotation,
} from './answer-annotation'
import { createAnnotation } from './service'

const SESSION = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const THREAD = 's_11111111_1111_4111_8111_111111111111'
const ANSWER = '22222222-2222-4222-8222-222222222222'
const PLAN = '66666666-6666-4666-8666-666666666666'
const OTHER = '77777777-7777-4777-8777-777777777777'
const PERSON = { kind: 'person' as const, peerId: null }
const answeredAt = new Date('2026-12-10T09:00:00.000Z')

const look = (documentId: string, items: Record<string, unknown>[]) => ({
  type: 'look',
  document: { id: documentId, name: 'A-101_Grundriss_EG.pdf', shelf: 'stored' },
  items,
})

const CARDS = [
  look(OTHER, [{ origin: 'answer', letter: 'A', page: 1, frame: 'page', scope: 'point', point: [0.5, 0.5] }]),
  look(PLAN, [
    { origin: 'look', page: 2, frame: 'page', scope: 'region', region: [0.1, 0.1, 0.5, 0.5] },
    { origin: 'answer', letter: 'B', page: 2, frame: 'page', scope: 'point', point: [0.7, 0.2] },
    { origin: 'answer', letter: 'A', page: 2, frame: 'page', scope: 'region', region: [0.41, 0.22, 0.05, 0.04] },
  ]),
]

const source = (over: Record<string, unknown>) => ({ number: 1, is_cited: true, page: 2, ...over })

const CITATIONS = {
  v: 1,
  sources: [
    source({ file_name: 'A-101_Grundriss_EG.pdf', document_id: 'col_p:A-101_Grundriss_EG.pdf', collection: 'col_p', title: 'A-101 Grundriss EG', shelf: 'project', kind: 'project', stored_document_id: PLAN }),
    source({ number: 2, file_name: 'Brandschutzkonzept_intern.pdf', document_id: 'col_p:Brandschutzkonzept_intern.pdf', collection: 'col_p', title: 'Brandschutzkonzept intern', shelf: 'project', kind: 'project', stored_document_id: OTHER }),
    source({ number: 3, file_name: 'OIB-RL-3.pdf', document_id: 'base:OIB-RL-3.pdf', collection: 'base', title: 'OIB-Richtlinie 3', shelf: 'base', kind: 'building_law', page: 9 }),
  ],
}

const ANSWER_TEXT = [
  '## Kurz',
  '',
  'Die Tür bei :place[A]{page=2 x=0.41 y=0.22 w=0.05 h=0.04} ist mit **90 cm** lichter Breite zu schmal für den Fluchtweg.',
  '',
  'Weitere Hinweise folgen im Detail.',
].join('\n')

const message = (over: Partial<Message> = {}) =>
  ({ id: ANSWER, role: 'assistant', content: ANSWER_TEXT, metadata: { cards: CARDS, citations: CITATIONS }, createdAt: answeredAt, ...over }) as Message

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(findMessageInConversation).mockResolvedValue(message())
  vi.mocked(getAccessibleDocument).mockResolvedValue({ id: PLAN, publishedVersionId: 'v3' } as Document)
})

describe('the answer’s point', () => {
  it('is the first paragraph of prose, its marks and emphasis gone', () => {
    expect(answerPoint(ANSWER_TEXT, CARDS)).toBe('Die Tür bei (A) ist mit 90 cm lichter Breite zu schmal für den Fluchtweg.')
  })

  it('ends at a sentence when the paragraph is long', () => {
    const long = `${'Ein Satz über die Tür. '.repeat(40)}Ende`
    const point = answerPoint(long, [])
    expect(point.length).toBeLessThanOrEqual(600)
    expect(point.endsWith('.')).toBe(true)
  })
})

describe('the answer’s sources on the annotation', () => {
  it('names the document itself and building law, and leaves out another document a reader may not open', () => {
    const line = answerSources({ citations: CITATIONS }, answeredAt, PLAN)
    expect(line).toContain('A-101 Grundriss EG')
    expect(line).toContain('OIB-Richtlinie 3')
    expect(line).not.toContain('Brandschutzkonzept')
    expect(line.split(' · ')).toHaveLength(2)
  })

  it('is empty when the answer cites nothing', () => {
    expect(answerSources({}, answeredAt, PLAN)).toBe('')
  })
})

describe('the first place the answer names on the document', () => {
  it('is its letter A on that document, a region as x, y, w, h', () => {
    expect(firstAnswerPlace(CARDS, PLAN)).toEqual({ page: 2, shape: 'region', x: 0.41, y: 0.22, w: 0.05, h: 0.04 })
  })

  it('is a point without a size', () => {
    expect(firstAnswerPlace(CARDS, OTHER)).toEqual({ page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null })
  })

  it('is the place the question framed when the answer names none there', () => {
    const framed = { origin: 'answer', page: 3, region: [0.3, 0.4, 0.1, 0.05] }
    expect(firstAnswerPlace([look(PLAN, [framed])], PLAN)).toEqual({ page: 3, shape: 'region', x: 0.3, y: 0.4, w: 0.1, h: 0.05 })
  })

  it('is a lettered place before the framed one', () => {
    const framed = { origin: 'answer', page: 3, region: [0.3, 0.4, 0.1, 0.05] }
    const lettered = { origin: 'answer', letter: 'A', page: 2, point: [0.5, 0.5] }
    expect(firstAnswerPlace([look(PLAN, [framed, lettered])], PLAN)).toMatchObject({ page: 2, shape: 'point' })
  })

  it('is none when the answer names no place there, whatever it looked at', () => {
    expect(firstAnswerPlace([look(PLAN, [{ origin: 'look', page: 2, region: [0.1, 0.1, 0.2, 0.2] }])], PLAN)).toBeNull()
    expect(firstAnswerPlace(undefined, PLAN)).toBeNull()
  })
})

describe('answerAnnotationDraft', () => {
  it('reads the answer as a reader of its conversation, and the document as a reader of it', async () => {
    const draft = await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)
    expect(requireResourceAccess).toHaveBeenCalledWith(SESSION, 'conversation', THREAD, 'viewer')
    expect(getAccessibleDocument).toHaveBeenCalledWith(SESSION, PLAN, 'read')
    expect(draft).toMatchObject({ documentId: PLAN, versionId: 'v3', place: { page: 2, shape: 'region' } })
    const [point, sources] = draft.body.split('\n\n')
    expect(point).toMatch(/^Die Tür bei \(A\) /)
    expect(sources).toMatch(/^A-101 Grundriss EG.* · OIB-Richtlinie 3/)
  })

  it.each([
    ['a question', message({ role: 'user' })],
    ['no message', null],
  ])('finds no answer in %s', async (_why, found) => {
    vi.mocked(findMessageInConversation).mockResolvedValue(found)
    await expect(answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('looks up no message for an id that is no UUID', async () => {
    await expect(answerAnnotationDraft(SESSION, THREAD, 'not-a-uuid', PLAN)).rejects.toBeInstanceOf(NotFoundError)
    expect(findMessageInConversation).not.toHaveBeenCalled()
  })
})

describe('setAnswerAsAnnotation', () => {
  it('sets the draft at the answer’s place as a person’s mark from an answer', async () => {
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)
    const call = vi.mocked(createAnnotation).mock.calls[0]
    expect(call?.[1]).toBe(PLAN)
    expect(call?.[2]).toMatchObject({ page: 2, shape: 'region', x: 0.41, y: 0.22, w: 0.05, h: 0.04, kind: 'hint' })
    expect(call?.[2].body).toMatch(/^Die Tür bei \(A\)/)
    expect(call?.[3]).toBe(PERSON)
    expect(call?.[4]).toBe(ANSWER_ORIGIN)
  })

  it('sets the person’s own text at the place they framed', async () => {
    const place = { page: 2, shape: 'point' as const, x: 0.3, y: 0.3, w: null, h: null }
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, body: 'Tür verbreitern, @Anna', place }, PERSON)
    expect(vi.mocked(createAnnotation).mock.calls[0]?.[2]).toMatchObject({ ...place, body: 'Tür verbreitern, @Anna' })
  })

  it('is a defect or a question only when the person says so', async () => {
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, kind: 'defect' }, PERSON)
    expect(vi.mocked(createAnnotation).mock.calls[0]?.[2]).toMatchObject({ kind: 'defect' })
  })

  it('asks for a place when the answer names none on the document', async () => {
    vi.mocked(findMessageInConversation).mockResolvedValue(message({ metadata: { citations: CITATIONS } }))
    await expect(setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)).rejects.toBeInstanceOf(UnprocessableError)
    expect(createAnnotation).not.toHaveBeenCalled()
  })
})
