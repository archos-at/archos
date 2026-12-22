/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { NewerRead, RevisionLinks } from './revision-links'

vi.mock('./access', () => ({ getAccessibleDocument: vi.fn(), findDocumentForSession: vi.fn() }))
vi.mock('./can-write', () => ({ canWriteDocument: vi.fn() }))
vi.mock('@/lib/upload-batches/repository', () => ({ listBatchDocuments: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn() }))
vi.mock('./shown-revision-links', () => ({ loadShownRevisionLinks: vi.fn() }))
vi.mock('./revision-link-names', () => ({ readCollectionDocuments: vi.fn() }))
vi.mock('./revision-service', () => ({ setRevisionLink: vi.fn(), finishChosenRevision: vi.fn().mockResolvedValue(undefined) }))

import { listBatchDocuments } from '@/lib/upload-batches/repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { findDocumentForSession, getAccessibleDocument } from './access'
import { canWriteDocument } from './can-write'
import { readCollectionDocuments } from './revision-link-names'
import { loadShownRevisionLinks } from './shown-revision-links'
import { answerRevisionQuestion, CHOICE_OUTLIVES_ITS_JOB_MS, revisionQuestionOf } from './revision-question'
import { finishChosenRevision, setRevisionLink } from './revision-service'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'a@b.test' } as AuthorizedSession
const request = new Request('https://grid.test/api/documents/new-1/revision-question', { method: 'POST' })

const doc = (id: string, overrides: Partial<Document> = {}): Document =>
  ({
    id,
    filename: `${id}.pdf`,
    collectionName: 'proj_abc',
    scope: 'project',
    projectId: 'p1',
    folderId: null,
    lifecycle: 'active',
    authoredBy: 'user',
    status: 'completed',
    screeningOutcome: 'clean',
    contentHash: 'h',
    screenedHash: 'h',
    createdBy: 'user-1',
    uploadBatchId: null,
    ...overrides,
  }) as Document

const suggesting = (of: string, overrides: Partial<RevisionLinks> = {}): RevisionLinks => ({
  supersededBy: null,
  supersedes: [],
  suggestion: { of: { id: of, filename: `${of}.pdf` }, confidence: 0.9, reason: 'Index B folgt auf A', basis: 'name' },
  changeSummary: null,
  ...overrides,
})

function collection(docs: Document[], facts: Record<string, RevisionLinks>, newer: Record<string, NewerRead>, indexes: Record<string, string>) {
  return docs.map(({ id, filename }) => ({
    id,
    filename,
    names: {
      supersededBy: facts[id]?.supersededBy?.id ?? null,
      supersedes: (facts[id]?.supersedes ?? []).map((ref) => ref.id),
      suggestion: facts[id]?.suggestion ? { ...facts[id].suggestion, of: facts[id].suggestion.of.id } : null,
      newer: newer[id] ?? null,
      change: null,
    },
    facts: indexes[id] ? { documentNumber: '201', title: 'Dachdraufsicht', revision: indexes[id] } : null,
  }))
}

function shelf(
  docs: Document[],
  facts: Record<string, RevisionLinks>,
  newer: Record<string, NewerRead> = {},
  indexes: Record<string, string> = {},
) {
  vi.mocked(readCollectionDocuments).mockResolvedValue(collection(docs, facts, newer, indexes))
  const byId = new Map(docs.map((row) => [row.id, row]))
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => byId.get(id) as Document)
  vi.mocked(findDocumentForSession).mockImplementation(async (_session, id) => byId.get(id) ?? null)
  vi.mocked(listBatchDocuments).mockImplementation(async (_org, batchId) => docs.filter((row) => row.uploadBatchId === batchId))
  vi.mocked(loadShownRevisionLinks).mockImplementation(
    async (_session, subjects) =>
      new Map(subjects.filter((row) => facts[row.id]).map((row) => [row.id, facts[row.id]] as const))
  )
}

beforeEach(() => {
  vi.mocked(shelfReaderFor).mockResolvedValue({ kind: 'member', userId: 'user-1' })
  vi.mocked(canWriteDocument).mockResolvedValue(true)
  vi.mocked(setRevisionLink).mockReset()
})

describe('the link question', () => {
  it('asks once about the suggested earlier document, for this sheet alone when it came on its own', async () => {
    shelf([doc('new-1'), doc('old-1')], { 'new-1': suggesting('old-1') })

    await expect(revisionQuestionOf(session, 'new-1')).resolves.toEqual({
      older: { id: 'old-1', filename: 'old-1.pdf' },
      basis: 'name',
      reason: 'Index B folgt auf A',
      doubts: [],
      reversible: false,
      series: [{ number: null, title: null, count: 2, newest: { id: 'new-1', filename: 'new-1.pdf', index: null } }],
      sheets: [{ newerId: 'new-1', olderId: 'old-1' }],
    })
  })

  it('asks nothing once linked, without a suggestion, or of a person who cannot link both', async () => {
    shelf([doc('new-1'), doc('old-1')], {
      'new-1': suggesting('old-1', { supersedes: [{ id: 'old-1', filename: 'old-1.pdf' }] }),
      'old-1': { supersededBy: { id: 'new-1', filename: 'new-1.pdf' }, supersedes: [], suggestion: null, changeSummary: null },
    })
    await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()

    shelf([doc('new-1'), doc('old-1')], {})
    await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()

    shelf([doc('new-1'), doc('old-1')], { 'new-1': suggesting('old-1') })
    vi.mocked(canWriteDocument).mockImplementation(async (_session, id) => id !== 'old-1')
    await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()
  })

  describe('the Fassung chosen at the upload', () => {
    const CHOSEN = '00000000-0000-4000-8000-00000000000b'
    const choosing = (failedAt?: string) =>
      doc('new-1', {
        metadata: { ingestContentHash: 'h', filingChoice: { revisionOfId: CHOSEN, ...(failedAt ? { revisionLinkFailedAt: failedAt } : {}) } },
      })

    it('asks for the chosen pair once its link did not go through, ahead of any suggestion', async () => {
      shelf([choosing('2026-12-11T07:00:00.000Z'), doc(CHOSEN, { filename: 'EG_Index_B.pdf' }), doc('old-1')], {
        'new-1': suggesting('old-1'),
      })

      await expect(revisionQuestionOf(session, 'new-1')).resolves.toEqual({
        older: { id: CHOSEN, filename: 'EG_Index_B.pdf' },
        basis: 'upload',
        reason: 'Beim Hochladen als neue Fassung gewählt, aber noch nicht verknüpft.',
        doubts: [],
        reversible: false,
        series: [],
        sheets: [{ newerId: 'new-1', olderId: CHOSEN }],
      })
    })

    it('asks nothing while the chosen link is still being tried, nor of a person who cannot link both', async () => {
      shelf([choosing(), doc(CHOSEN), doc('old-1')], { 'new-1': suggesting('old-1') })
      await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()

      shelf([choosing('2026-12-11T07:00:00.000Z'), doc(CHOSEN)], {})
      vi.mocked(canWriteDocument).mockImplementation(async (_session, id) => id !== CHOSEN)
      await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()
    })

    it('asks for a choice still waiting once the upload is older than its job and the retries take', async () => {
      const stale = new Date(Date.now() - CHOICE_OUTLIVES_ITS_JOB_MS - 60_000)
      shelf([doc('new-1', { ...choosing(), createdAt: stale }), doc(CHOSEN)], {})
      await expect(revisionQuestionOf(session, 'new-1')).resolves.toMatchObject({ older: { id: CHOSEN }, basis: 'upload' })

      shelf([doc('new-1', { ...choosing(), createdAt: new Date() }), doc(CHOSEN)], {})
      await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()
    })

    it('counts that hour from when the Fassung was chosen, so a replace upload onto an old row waits for its job', async () => {
      const longAgo = new Date(Date.now() - 30 * 24 * 60 * 60_000)
      const replacedWith = (chosenAt: Date) =>
        doc('new-1', {
          createdAt: longAgo,
          metadata: { ingestContentHash: 'h', filingChoice: { revisionOfId: CHOSEN, chosenAt: chosenAt.toISOString() } },
        })

      shelf([replacedWith(new Date()), doc(CHOSEN)], {})
      await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()

      shelf([replacedWith(new Date(Date.now() - CHOICE_OUTLIVES_ITS_JOB_MS - 60_000)), doc(CHOSEN)], {})
      await expect(revisionQuestionOf(session, 'new-1')).resolves.toMatchObject({ older: { id: CHOSEN }, basis: 'upload' })
    })

    it('falls back to the suggestion when the chosen document can no longer be asked about', async () => {
      shelf([choosing('2026-12-11T07:00:00.000Z'), doc(CHOSEN, { lifecycle: 'archived' }), doc('old-1')], {
        'new-1': suggesting('old-1'),
      })

      await expect(revisionQuestionOf(session, 'new-1')).resolves.toMatchObject({ older: { id: 'old-1' }, basis: 'name' })
    })

    it('finishes a link the backend already holds, as the job would have, and asks nothing', async () => {
      vi.mocked(finishChosenRevision).mockClear()
      const newer = choosing('2026-12-11T07:00:00.000Z')
      const older = doc(CHOSEN)
      shelf([newer, older], {
        'new-1': suggesting('old-1', { supersedes: [{ id: CHOSEN, filename: `${CHOSEN}.pdf` }] }),
      })

      await expect(revisionQuestionOf(session, 'new-1')).resolves.toBeNull()
      expect(finishChosenRevision).toHaveBeenCalledWith('org-1', newer, older)
    })

    it('finishes nothing while the chosen pair is not linked yet', async () => {
      vi.mocked(finishChosenRevision).mockClear()
      shelf([choosing('2026-12-11T07:00:00.000Z'), doc(CHOSEN)], { 'new-1': suggesting('old-1') })

      await expect(revisionQuestionOf(session, 'new-1')).resolves.toMatchObject({ older: { id: CHOSEN }, basis: 'upload' })
      expect(finishChosenRevision).not.toHaveBeenCalled()
    })

    it('links the chosen pair by hand on yes, from the plan', async () => {
      shelf([choosing('2026-12-11T07:00:00.000Z'), doc(CHOSEN)], {})
      vi.mocked(setRevisionLink).mockResolvedValue({ id: 'new-1', revision: null, older: { id: CHOSEN, revision: null } })

      const answer = await answerRevisionQuestion(session, 'new-1', { older: CHOSEN, answer: 'yes' }, request)

      expect(setRevisionLink).toHaveBeenCalledWith(session, 'new-1', CHOSEN, true, request, 'plan')
      expect(answer.answered).toEqual([{ newerId: 'new-1', olderId: CHOSEN }])
    })
  })

  it('asks a set once: the other sheets of the upload whose suggestion names a sheet of the earlier set', async () => {
    const newer = (id: string) => doc(id, { uploadBatchId: 'batch-new' })
    const older = (id: string) => doc(id, { uploadBatchId: 'batch-old' })
    shelf([newer('new-1'), newer('new-2'), newer('new-3'), newer('new-4'), older('old-1'), older('old-2'), doc('elsewhere')], {
      'new-1': suggesting('old-1'),
      'new-2': suggesting('old-2'),
      'new-3': suggesting('elsewhere'),
      'new-4': suggesting('old-1'),
    })

    const question = await revisionQuestionOf(session, 'new-1')

    expect(question?.sheets).toEqual([
      { newerId: 'new-1', olderId: 'old-1' },
      { newerId: 'new-2', olderId: 'old-2' },
    ])
  })

  it('answers yes by linking every sheet from the plan, and names a sheet another reason kept', async () => {
    const newer = (id: string) => doc(id, { uploadBatchId: 'batch-new' })
    const older = (id: string) => doc(id, { uploadBatchId: 'batch-old' })
    shelf([newer('new-1'), newer('new-2'), newer('new-3'), older('old-1'), older('old-2'), older('old-3')], {
      'new-1': suggesting('old-1'),
      'new-2': suggesting('old-2'),
      'new-3': suggesting('old-3'),
    })
    vi.mocked(setRevisionLink).mockImplementation(async (_session, newerId) => {
      if (newerId === 'new-2') throw new ForbiddenError('closed folder')
      return { id: newerId, revision: null, older: { id: newerId.replace('new', 'old'), revision: null } }
    })

    vi.mocked(loadShownRevisionLinks).mockResolvedValue(new Map())

    const answer = await answerRevisionQuestion(session, 'new-1', { older: 'old-1', answer: 'yes' }, request)

    expect(vi.mocked(setRevisionLink).mock.calls.map((call) => [call[1], call[2], call[3], call[5]])).toEqual([
      ['new-1', 'old-1', true, 'plan'],
      ['new-2', 'old-2', true, 'plan'],
      ['new-3', 'old-3', true, 'plan'],
    ])
    expect(answer).toEqual({
      answer: 'yes',
      answered: [
        { newerId: 'new-1', olderId: 'old-1' },
        { newerId: 'new-3', olderId: 'old-3' },
      ],
      skipped: [{ newerId: 'new-2', olderId: 'old-2', reason: 'FORBIDDEN' }],
      revisions: [
        { id: 'new-1', revision: null },
        { id: 'old-1', revision: null },
        { id: 'new-3', revision: null },
        { id: 'old-3', revision: null },
      ],
    })
  })

  describe('three states of one sheet', () => {
    const read = (by: string, doubts: NewerRead['doubts'] = []): NewerRead => ({ by, basis: 'title_block', reason: 'Gleiche Nummer', doubts })
    const states = ['a', 'b', 'c'].map((id) => doc(id, { uploadBatchId: 'batch-1' }))
    const indexes = { a: 'A', b: 'B', c: 'C' }
    const chain = { a: read('b'), b: read('c') }
    const linkedTo = (id: string): RevisionLinks => ({ supersededBy: { id, filename: `${id}.pdf` }, supersedes: [], suggestion: null, changeSummary: null })

    it.each(['a', 'b', 'c'])('puts one question for all of them, whichever is open (%s)', async (open) => {
      shelf(states, {}, chain, indexes)
      const question = await revisionQuestionOf(session, open)
      expect(question?.series).toEqual([
        { number: '201', title: 'Dachdraufsicht', count: 3, newest: { id: 'c', filename: 'c.pdf', index: 'C' } },
      ])
      expect(new Set(question?.sheets.map((pair) => `${pair.olderId}<${pair.newerId}`))).toEqual(new Set(['a<b', 'b<c']))
    })

    it('still asks about A once C replaced B', async () => {
      shelf(states, { b: linkedTo('c') }, { a: read('b') }, indexes)
      for (const open of ['a', 'b', 'c']) {
        const question = await revisionQuestionOf(session, open)
        expect(question).toMatchObject({ sheets: [{ newerId: 'b', olderId: 'a' }], series: [{ count: 3, newest: { id: 'c' } }] })
      }
    })

    it('leaves out a state the person may not open, and does not count it', async () => {
      shelf(states, {}, chain, indexes)
      vi.mocked(findDocumentForSession).mockImplementation(async (_session, id) => (id === 'c' ? null : (states.find((row) => row.id === id) ?? null)))
      const question = await revisionQuestionOf(session, 'a')
      expect(question).toMatchObject({ sheets: [{ newerId: 'b', olderId: 'a' }], series: [{ count: 2, newest: { id: 'b' } }] })
      expect(JSON.stringify(question)).not.toContain('c.pdf')
    })

    it('asks about a pair whose reading clashes alone, and never links it with the others', async () => {
      shelf([...states, doc('other')], {}, { ...chain, other: read('c', ['title']) }, indexes)
      expect((await revisionQuestionOf(session, 'a'))?.sheets).not.toContainEqual({ newerId: 'c', olderId: 'other' })
      expect(await revisionQuestionOf(session, 'other')).toMatchObject({
        doubts: ['title'],
        reversible: true,
        sheets: [{ newerId: 'c', olderId: 'other' }],
      })
    })

    it('links the other way round where the person says so', async () => {
      shelf([doc('x'), doc('y')], {}, { x: read('y', ['order']) })
      vi.mocked(setRevisionLink).mockResolvedValue({ id: 'x', revision: null, older: { id: 'y', revision: null } })
      const answer = await answerRevisionQuestion(session, 'x', { older: 'x', answer: 'reversed' }, request)
      expect(vi.mocked(setRevisionLink).mock.calls.map((call) => call.slice(1, 4))).toEqual([['x', 'y', true]])
      expect(answer.answered).toEqual([{ newerId: 'x', olderId: 'y' }])
    })

    it('takes a no for the sheet on the screen only, not for the rest of the upload', async () => {
      const second = ['p', 'q'].map((id) => doc(id, { uploadBatchId: 'batch-1' }))
      shelf([...states, ...second], {}, { ...chain, p: read('q') }, indexes)
      vi.mocked(setRevisionLink).mockImplementation(async (_session, id, older) => ({ id, revision: null, older: { id: older, revision: null } }))
      expect((await revisionQuestionOf(session, 'a'))?.sheets).toHaveLength(3)
      await answerRevisionQuestion(session, 'a', { older: 'a', answer: 'no' }, request)
      expect(vi.mocked(setRevisionLink).mock.calls.map((call) => call.slice(1, 4))).toEqual([
        ['b', 'a', false],
        ['c', 'b', false],
      ])
    })
  })

  it('answers no by refusing the pair, so it is not asked again', async () => {
    shelf([doc('new-1'), doc('old-1')], { 'new-1': suggesting('old-1') })
    vi.mocked(setRevisionLink).mockResolvedValue({ id: 'new-1', revision: null, older: { id: 'old-1', revision: null } })

    await answerRevisionQuestion(session, 'new-1', { older: 'old-1', answer: 'no' }, request)

    expect(setRevisionLink).toHaveBeenCalledWith(session, 'new-1', 'old-1', false, request, 'plan')
  })

  it('refuses an answer to a question that names another document now, and answers nothing left to ask', async () => {
    shelf([doc('new-1'), doc('old-1')], { 'new-1': suggesting('old-1') })
    await expect(answerRevisionQuestion(session, 'new-1', { older: 'old-9', answer: 'yes' }, request)).rejects.toMatchObject({
      status: 409,
    })

    shelf([doc('new-1'), doc('old-1')], {})
    await expect(answerRevisionQuestion(session, 'new-1', { older: 'old-1', answer: 'yes' }, request)).resolves.toEqual({
      answer: 'yes',
      answered: [],
      skipped: [],
      revisions: [],
    })
    expect(setRevisionLink).not.toHaveBeenCalled()
  })
})
