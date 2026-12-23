/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ findMessageInConversation: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/citations/style', () => ({ citationStylesFor: vi.fn(async () => null) }))
vi.mock('@/lib/documents/can-write', () => ({ canWriteDocument: vi.fn(async () => true) }))
vi.mock('@/lib/documents/version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findDocumentVersion: vi.fn() }))
vi.mock('./service', () => ({ createAnnotation: vi.fn(async () => ({ annotation: { id: 'a1', number: 4 } })) }))
vi.mock('./answer-annotation-repository', () => ({
  AnswerAlreadySetError: class AnswerAlreadySetError extends Error {},
  findAnswerAnnotation: vi.fn(async () => null),
}))

import { ApiError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findMessageInConversation } from '@/lib/conversations/repository'
import type { Document } from '@/lib/db/schema/documents'
import type { Message } from '@/lib/db/schema/messages'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { requireResourceAccess } from '@/lib/sharing/access'
import { normalizeAgentAnswerMetadata } from '@/lib/conversations/agent-answer-metadata'
import {
  answerAnnotationDraft,
  answerBody,
  answerPoint,
  firstAnswerPlace,
  setAnswerAsAnnotation,
} from './answer-annotation'
import { AnswerAlreadySetError, findAnswerAnnotation } from './answer-annotation-repository'
import { createAnnotation } from './service'
import { VersionMovedError } from './version-guard'

const SESSION = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const THREAD = 's_11111111_1111_4111_8111_111111111111'
const ANSWER = '22222222-2222-4222-8222-222222222222'
const PLAN = '66666666-6666-4666-8666-666666666666'
const OTHER = '77777777-7777-4777-8777-777777777777'
const PERSON = { kind: 'person' as const, peerId: null }
const answeredAt = new Date('2026-12-10T09:00:00.000Z')
const V3 = '33333333-3333-4333-8333-333333333333'
const V2 = '44444444-4444-4444-8444-444444444444'
const anyRevision = (documentId: string) => ({ documentId, answeredAt, revision: null })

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

const fromAgent = (over: Record<string, unknown>) => ({ source_type: 'knowledge_layer', origin: 'kb', page: 2, ...over })

const project = { collection: 'col_p', shelf: 'project', kind: 'project', lane: 'project', lane_label: 'Projektwissen', binding_status: 'unknown' }

const AGENT_SOURCES = [
  fromAgent({
    ...project,
    number: 1,
    tool: 'look',
    document_id: `doc:id:${PLAN}`,
    stored_document_id: PLAN,
    content: '[KB] A-101_Grundriss_EG.pdf, p.2',
    citation_key: 'A-101_Grundriss_EG.pdf, p.2',
    file_name: 'A-101_Grundriss_EG.pdf',
    title: 'A-101 Grundriss EG',
    snippet: 'Gelesen: T 90 (label, high)',
    regions: [{ box: [0.1, 0.1, 0.5, 0.5] }],
  }),
  fromAgent({
    ...project,
    number: 2,
    tool: 'knowledge_search',
    document_id: `doc:id:${OTHER}`,
    stored_document_id: OTHER,
    content: '[KB] Brandschutzkonzept_intern.pdf, p.2',
    citation_key: 'Brandschutzkonzept_intern.pdf, p.2',
    file_name: 'Brandschutzkonzept_intern.pdf',
    title: 'Brandschutzkonzept intern',
  }),
  fromAgent({
    number: 3,
    tool: 'knowledge_search',
    document_id: 'doc:base:oib-rl-3.pdf',
    content: '[KB] OIB-RL-3.pdf, p.9',
    citation_key: 'OIB-RL-3.pdf, p.9',
    file_name: 'OIB-RL-3.pdf',
    title: 'OIB-Richtlinie 3',
    collection: 'base',
    shelf: 'base',
    kind: 'building_law',
    page: 9,
  }),
]

const CITATIONS = normalizeAgentAnswerMetadata({ sources: AGENT_SOURCES })?.citations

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
  vi.mocked(getAccessibleDocument).mockResolvedValue({ id: PLAN, publishedVersionId: V3, scope: 'project' } as Document)
  vi.mocked(canWriteDocument).mockResolvedValue(true)
  vi.mocked(findAnswerAnnotation).mockResolvedValue(null)
  vi.mocked(findDocumentVersion).mockResolvedValue({ id: V3, publishedAt: new Date('2026-12-01T00:00:00Z'), createdAt: new Date('2026-12-01T00:00:00Z') } as DocumentVersion)
})

const bodyOf = (metadata: Record<string, unknown>, content = '') => answerBody(content, metadata, answeredAt, PLAN).split('\n\n')

const refusal = async (run: Promise<unknown>) => {
  const error = await run.catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(ApiError)
  return { status: (error as ApiError).status, ...((error as ApiError).details as Record<string, unknown>) }
}

describe('the answer’s point', () => {
  it('is the first paragraph of prose, its marks and emphasis gone', () => {
    expect(answerPoint(ANSWER_TEXT, CARDS, new Set())).toBe('Die Tür bei (A) ist mit 90 cm lichter Breite zu schmal für den Fluchtweg.')
  })

  it('keeps the underscores of file names, plain or in code, and drops only the marks around them (QA: „FloorPlanGFIndexB.pdf“)', () => {
    const files = '- `Floor_Plan_GF_Index_B.pdf` und Floor_Plan_GF_Index_C.pdf\n- **Site_photo_study_door.png**, *neu*, _alt_ und __fett__ mit snake_case_name'

    expect(answerPoint(files, [], new Set())).toBe(
      'Floor_Plan_GF_Index_B.pdf und Floor_Plan_GF_Index_C.pdf Site_photo_study_door.png, neu, alt und fett mit snake_case_name'
    )
  })

  it('reads an escaped mark as the character it stands for', () => {
    expect(answerPoint('Datei Haus\\_Sonne\\*.pdf und `a*b`', [], new Set())).toBe('Datei Haus_Sonne*.pdf und a*b')
  })

  it('ends at a sentence when the paragraph is long', () => {
    const long = `${'Ein Satz über die Tür. '.repeat(40)}Ende`
    const point = answerPoint(long, [], new Set())
    expect(point.length).toBeLessThanOrEqual(600)
    expect(point.endsWith('.')).toBe(true)
  })

  it('keeps a citation mark only while its source is named on the annotation (QA: „…eingetragen. [1]“ with no source)', () => {
    const marked = 'Im Grundriss sind 12 Steckdosen eingetragen [1], im internen Konzept sind es 14 [2]. Die Tür ist T 90 [3].'
    const [point] = bodyOf({ citations: CITATIONS }, marked)

    expect(point).toBe('Im Grundriss sind 12 Steckdosen eingetragen [1], im internen Konzept sind es 14. Die Tür ist T 90 [3].')
    expect(answerPoint(marked, [], new Set())).toBe('Im Grundriss sind 12 Steckdosen eingetragen, im internen Konzept sind es 14. Die Tür ist T 90.')
  })

  it('keeps the marks of two passages on the same page of a named document', () => {
    const samePage = { ...AGENT_SOURCES[0], number: 4, snippet: 'Gelesen: 90 cm (label, high)' }
    const citations = normalizeAgentAnswerMetadata({ sources: [...AGENT_SOURCES, samePage] })?.citations
    const [point] = bodyOf({ citations }, 'Die Tür ist T 90 [1] und 90 cm breit [4], laut Konzept zu schmal [2].')

    expect(point).toBe('Die Tür ist T 90 [1] und 90 cm breit [4], laut Konzept zu schmal.')
  })

  it('reads a run of half a million blanks, which only a single pass ever finishes', () => {
    const blanks = `Die Tür${' '.repeat(500_000)}ist zu schmal [1] [2].`

    expect(answerPoint(blanks, [], new Set([1]))).toBe('Die Tür ist zu schmal [1].')
  })
})

describe('the answer’s sources on the annotation', () => {
  it('names the document itself and building law, and leaves out another document a reader may not open', () => {
    const [line] = bodyOf({ citations: CITATIONS })
    expect(line).toContain('A-101 Grundriss EG')
    expect(line).toContain('OIB-Richtlinie 3')
    expect(line).not.toContain('Brandschutzkonzept')
    expect(line.split(' · ')).toHaveLength(2)
  })

  it('names the plan a look read, as the agent stores that citation: its id as doc:id: and the stored document beside it', () => {
    const stored = (CITATIONS as { sources: Record<string, unknown>[] }).sources[0]
    expect(stored).toMatchObject({ document_id: `doc:id:${PLAN}`, stored_document_id: PLAN, tool: 'look' })
    expect(bodyOf({ citations: CITATIONS })[0]).toContain('A-101 Grundriss EG')
  })

  it('names the plan of an answer stored before the stored document was kept, from its doc:id: alone', () => {
    const now = CITATIONS as { sources: Record<string, unknown>[] }
    const before = { ...now, sources: now.sources.map(({ stored_document_id: _kept, ...source }) => source) }
    expect(before.sources[0]).not.toHaveProperty('stored_document_id')

    const [point, line] = bodyOf({ citations: before }, 'Steckdosen [1], Konzept [2], Tür [3].')
    expect(line).toContain('A-101 Grundriss EG')
    expect(line).not.toContain('Brandschutzkonzept')
    expect(point).toBe('Steckdosen [1], Konzept, Tür [3].')

    const notAnId = normalizeAgentAnswerMetadata({
      sources: [{ ...AGENT_SOURCES[0], stored_document_id: undefined, document_id: 'doc:id:A-101_Grundriss_EG.pdf' }],
    })?.citations
    expect(answerBody('', { citations: notAnId }, answeredAt, PLAN)).toBe('')
  })

  it('is empty when the answer cites nothing', () => {
    expect(answerBody('', {}, answeredAt, PLAN)).toBe('')
  })
})

describe('the first place the answer names on the document', () => {
  it('is its letter A on that document, a region as x, y, w, h', () => {
    expect(firstAnswerPlace(CARDS, anyRevision(PLAN))).toEqual({ page: 2, shape: 'region', x: 0.41, y: 0.22, w: 0.05, h: 0.04 })
  })

  it('is a point without a size', () => {
    expect(firstAnswerPlace(CARDS, anyRevision(OTHER))).toEqual({ page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null })
  })

  it('is the place the question framed when the answer names none there', () => {
    const framed = { origin: 'answer', page: 3, region: [0.3, 0.4, 0.1, 0.05] }
    expect(firstAnswerPlace([look(PLAN, [framed])], anyRevision(PLAN))).toEqual({ page: 3, shape: 'region', x: 0.3, y: 0.4, w: 0.1, h: 0.05 })
  })

  it('is a lettered place before the framed one', () => {
    const framed = { origin: 'answer', page: 3, region: [0.3, 0.4, 0.1, 0.05] }
    const lettered = { origin: 'answer', letter: 'A', page: 2, point: [0.5, 0.5] }
    expect(firstAnswerPlace([look(PLAN, [framed, lettered])], anyRevision(PLAN))).toMatchObject({ page: 2, shape: 'point' })
  })

  it('is never a place on an image the answer looked at, only one on the page', () => {
    const onImage = { origin: 'answer', letter: 'A', page: 2, frame: 'image', region: [0.1, 0.1, 0.2, 0.2] }
    const onPage = { origin: 'answer', letter: 'B', page: 2, frame: 'page', point: [0.6, 0.6] }
    expect(firstAnswerPlace([look(PLAN, [onImage, onPage])], anyRevision(PLAN))).toMatchObject({ shape: 'point', x: 0.6, y: 0.6 })
    expect(firstAnswerPlace([look(PLAN, [onImage])], anyRevision(PLAN))).toBeNull()
  })

  it('is read on the Fassung it was named on: its revision, else the one current when the answer was given', () => {
    const revision = { versionId: V3, from: new Date('2026-12-01T00:00:00Z'), until: null }
    const onV2 = { origin: 'answer', letter: 'A', page: 2, revision_id: V2, point: [0.2, 0.2] }
    const onV3 = { origin: 'answer', letter: 'B', page: 2, revision_id: V3, point: [0.3, 0.3] }
    const unnamed = { origin: 'answer', letter: 'C', page: 2, point: [0.4, 0.4] }
    expect(firstAnswerPlace([look(PLAN, [onV2, onV3])], { documentId: PLAN, answeredAt, revision })).toMatchObject({ x: 0.3 })
    expect(firstAnswerPlace([look(PLAN, [onV2, unnamed])], { documentId: PLAN, answeredAt, revision })).toMatchObject({ x: 0.4 })
    const before = new Date('2026-11-20T00:00:00Z')
    expect(firstAnswerPlace([look(PLAN, [unnamed])], { documentId: PLAN, answeredAt: before, revision })).toBeNull()
  })

  it('is none when the answer names no place there, whatever it looked at', () => {
    expect(firstAnswerPlace([look(PLAN, [{ origin: 'look', page: 2, region: [0.1, 0.1, 0.2, 0.2] }])], anyRevision(PLAN))).toBeNull()
    expect(firstAnswerPlace(undefined, anyRevision(PLAN))).toBeNull()
  })
})

describe('answerAnnotationDraft', () => {
  it('reads the answer as a reader of its conversation, and the document as a reader of it', async () => {
    const draft = await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)
    expect(requireResourceAccess).toHaveBeenCalledWith(SESSION, 'conversation', THREAD, 'viewer')
    expect(getAccessibleDocument).toHaveBeenCalledWith(SESSION, PLAN, 'read')
    expect(draft).toMatchObject({ documentId: PLAN, versionId: V3, place: { page: 2, shape: 'region' }, canSet: true, alreadySet: null })
    const [point, sources] = draft.body.split('\n\n')
    expect(point).toMatch(/^Die Tür bei \(A\) /)
    expect(sources).toMatch(/^A-101 Grundriss EG.* · OIB-Richtlinie 3/)
  })

  it('names only whole sources that fit 2,000 characters, and keeps no mark whose source it left out', async () => {
    const laws = Array.from({ length: 40 }, (_, index) =>
      fromAgent({
        number: index + 1,
        tool: 'knowledge_search',
        document_id: `doc:base:richtlinie-${index + 1}.pdf`,
        content: `[KB] richtlinie-${index + 1}.pdf, p.9`,
        citation_key: `richtlinie-${index + 1}.pdf, p.9`,
        file_name: `richtlinie-${index + 1}.pdf`,
        title: `Richtlinie ${index + 1} ${'zum Brandschutz in Gebäuden und an Fluchtwegen '.repeat(3).trim()}`,
        collection: 'base',
        shelf: 'base',
        kind: 'building_law',
        page: 9,
      })
    )
    const citations = normalizeAgentAnswerMetadata({ sources: laws })?.citations
    const marks = laws.map((_, index) => `[${index + 1}]`).join(' ')
    vi.mocked(findMessageInConversation).mockResolvedValue(message({ content: `Die Tür ist zu schmal ${marks}.`, metadata: { cards: CARDS, citations } }))

    const draft = await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)
    const [point = '', line = ''] = draft.body.split('\n\n')
    const marked = [...point.matchAll(/\[(\d+)\]/g)].map(([, number]) => Number(number))

    expect(draft.body.length).toBeLessThanOrEqual(2000)
    expect(marked.length).toBeGreaterThan(0)
    expect(marked.length).toBeLessThan(40)
    for (const number of marked) expect(line).toContain(`Richtlinie ${number} zum`)
    expect(line.split(' · ').every((label) => label.includes('Fluchtwegen'))).toBe(true)
  })

  it('leaves no bare citation mark when the answer rests on a source the draft leaves out', async () => {
    vi.mocked(findMessageInConversation).mockResolvedValue(message({ content: 'Laut Konzept fehlen hier zwei Steckdosen [2].' }))
    const draft = await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)
    expect(draft.body.split('\n\n')[0]).toBe('Laut Konzept fehlen hier zwei Steckdosen.')
  })

  it.each([
    ['a question', message({ role: 'user' })],
    ['no message', null],
  ])('finds no answer in %s', async (_why, found) => {
    vi.mocked(findMessageInConversation).mockResolvedValue(found)
    await expect(answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('says the person may not set it when they may only read the document', async () => {
    vi.mocked(canWriteDocument).mockResolvedValue(false)
    expect(await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)).toMatchObject({ canSet: false })
  })

  it('says which Anmerkung the answer already is on the document', async () => {
    vi.mocked(findAnswerAnnotation).mockResolvedValue({ id: 'a9', number: 7 })
    expect(await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)).toMatchObject({ alreadySet: { id: 'a9', number: 7 } })
    expect(findAnswerAnnotation).toHaveBeenCalledWith('org_1', PLAN, ANSWER)
  })

  it('finds no document the person may not read, as if it did not exist', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'no'))
    await expect(answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('looks up no message for an id that is no UUID', async () => {
    await expect(answerAnnotationDraft(SESSION, THREAD, 'not-a-uuid', PLAN)).rejects.toBeInstanceOf(NotFoundError)
    expect(findMessageInConversation).not.toHaveBeenCalled()
  })
})

describe('a place the answer named without its Fassung', () => {
  it('counts from when the current Fassung was published, not from when its draft was made', async () => {
    const drafted = new Date('2026-12-01T00:00:00Z')
    const published = new Date('2026-12-12T00:00:00Z')
    vi.mocked(findDocumentVersion).mockResolvedValue({ id: V3, createdAt: drafted, publishedAt: published } as DocumentVersion)

    expect((await answerAnnotationDraft(SESSION, THREAD, ANSWER, PLAN)).place).toBeNull()
  })
})

describe('setAnswerAsAnnotation', () => {
  it('sets the draft at the answer’s place as a person’s mark from an answer', async () => {
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)
    const call = vi.mocked(createAnnotation).mock.calls[0]
    expect(call?.[1]).toBe(PLAN)
    expect(call?.[2]).toMatchObject({ page: 2, shape: 'region', x: 0.41, y: 0.22, w: 0.05, h: 0.04, kind: 'defect' })
    expect(call?.[2].body).toMatch(/^Die Tür bei \(A\)/)
    expect(call?.[3]).toBe(PERSON)
    expect(call?.[4]).toEqual({ answerMessageId: ANSWER, versionId: V3 })
  })

  it('sets it on the Fassung it checked, and refuses when another became current before the write (version_changed)', async () => {
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)
    expect(vi.mocked(createAnnotation).mock.calls[0]?.[2]).toMatchObject({ versionId: V3 })

    vi.mocked(createAnnotation).mockRejectedValueOnce(new VersionMovedError())
    expect(await refusal(setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON))).toMatchObject({
      status: 409,
      reason: 'version_changed',
    })
  })

  it('sets the person’s own text at the place they framed', async () => {
    const place = { page: 2, shape: 'point' as const, x: 0.3, y: 0.3, w: null, h: null }
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, body: 'Tür verbreitern, @Anna', place }, PERSON)
    expect(vi.mocked(createAnnotation).mock.calls[0]?.[2]).toMatchObject({ ...place, body: 'Tür verbreitern, @Anna' })
  })

  describe('on the words of a text', () => {
    const passage = { exact: 'Die Tür ist breit', prefix: '', suffix: '' }
    const text = (filename: string, contentType: string) =>
      vi.mocked(getAccessibleDocument).mockResolvedValue({ id: PLAN, publishedVersionId: V3, scope: 'project', authoredBy: 'user', filename, contentType } as Document)

    beforeEach(() => {
      vi.mocked(findMessageInConversation).mockResolvedValue(message({ metadata: { citations: CITATIONS } }))
    })

    it('sets it on the words sent, though the answer names no place on a page', async () => {
      text('Notiz.md', 'text/markdown')
      await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, passage }, PERSON)

      expect(vi.mocked(createAnnotation).mock.calls[0]?.[2]).toMatchObject({ passage, page: 1, shape: 'point', w: null, h: null, kind: 'defect' })
      expect(vi.mocked(createAnnotation).mock.calls[0]?.[4]).toEqual({ answerMessageId: ANSWER, versionId: V3 })
    })

    it('does not refuse a page that settled since the draft was read', async () => {
      text('Notiz.md', 'text/markdown')
      await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, versionId: V2, passage }, PERSON)

      expect(createAnnotation).toHaveBeenCalledTimes(1)
    })

    it('still refuses another text file of which a newer version came (version_changed)', async () => {
      text('Raumliste.csv', 'text/csv')
      const run = setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, versionId: V2, passage }, PERSON)

      expect(await refusal(run)).toMatchObject({ status: 409, reason: 'version_changed', versionId: V3 })
      expect(createAnnotation).not.toHaveBeenCalled()
    })
  })

  it('is another kind only when the person says so', async () => {
    await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, kind: 'question' }, PERSON)
    expect(vi.mocked(createAnnotation).mock.calls[0]?.[2]).toMatchObject({ kind: 'question' })
  })

  it('asks for a place when the answer names none on the document (no_place)', async () => {
    vi.mocked(findMessageInConversation).mockResolvedValue(message({ metadata: { citations: CITATIONS } }))
    const run = setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)
    expect(await refusal(run)).toMatchObject({ status: 422, reason: 'no_place' })
    expect(createAnnotation).not.toHaveBeenCalled()
  })

  it('asks for text when the answer has none to set (no_text)', async () => {
    vi.mocked(findMessageInConversation).mockResolvedValue(message({ content: '## Kurz', metadata: { cards: CARDS } }))
    const run = setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)
    expect(await refusal(run)).toMatchObject({ status: 422, reason: 'no_text' })
  })

  it('refuses a place the answer read on another Fassung (version_changed), and a draft from one no longer current', async () => {
    const onV2 = look(PLAN, [{ origin: 'answer', letter: 'A', page: 2, revision_id: V2, point: [0.5, 0.5] }])
    vi.mocked(findMessageInConversation).mockResolvedValue(message({ metadata: { cards: [onV2] } }))
    expect(await refusal(setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON))).toMatchObject({
      status: 409,
      reason: 'version_changed',
    })
    vi.mocked(findMessageInConversation).mockResolvedValue(message())
    expect(await refusal(setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN, versionId: V2 }, PERSON))).toMatchObject({
      status: 409,
      reason: 'version_changed',
      versionId: V3,
    })
    expect(createAnnotation).not.toHaveBeenCalled()
  })

  it('sets an answer once on a document, and names the Anmerkung it already is (already_set)', async () => {
    vi.mocked(findAnswerAnnotation).mockResolvedValue({ id: 'a9', number: 7 })
    const run = setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON)
    expect(await refusal(run)).toMatchObject({ status: 409, reason: 'already_set', annotationId: 'a9', number: 7 })
    expect(createAnnotation).not.toHaveBeenCalled()
  })

  it('answers a set that raced another the same way, from the index that refused it', async () => {
    vi.mocked(createAnnotation).mockRejectedValueOnce(new AnswerAlreadySetError())
    vi.mocked(findAnswerAnnotation).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'a9', number: 7 })
    const error = await setAnswerAsAnnotation(SESSION, THREAD, ANSWER, { documentId: PLAN }, PERSON).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ConflictError)
    expect((error as ConflictError).details).toMatchObject({ reason: 'already_set', annotationId: 'a9' })
  })
})
