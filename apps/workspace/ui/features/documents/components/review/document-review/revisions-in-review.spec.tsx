import { act, renderHook, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { carriedOf, lensOf } from '../revision-changes/in-panel'
import { useRevisionsInReview } from './revisions-in-review'

const opened = vi.hoisted(() => ({ files: [] as unknown[] }))
vi.mock('../../revision-compare/lib/page-source', () => ({
  openPageSource: async (file: unknown) => {
    opened.files.push(file)
    return { pageCount: 1, pageSize: async () => ({ width: 800, height: 600 }), render: () => ({ promise: Promise.resolve(), cancel: () => {} }), destroy: () => {} }
  },
}))

const compared = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock('../../revision-compare', () => ({
  useRevisionCompare: () => ({ openRevisionCompare: (...args: unknown[]) => compared.calls.push(args), closeRevisionCompare: () => false, compareElement: null }),
}))

const revision = (number: number, versionId: string, current: boolean) => ({
  versionId,
  number,
  current,
  uploadedAt: '2026-12-15T09:00:00.000Z',
  titleBlock: null,
  review: null,
  note: null,
  brought: null,
})

const item = (id: string, overrides: Partial<AnnotationView> = {}) => ({ id, kind: 'defect', doneBy: null, doneByName: null, ...overrides }) as AnnotationView

function reviewOf({ current = true, state = 'aligned' as 'aligned' | 'failed', view = null as unknown } = {}): DocumentReview {
  const four = revision(4, 'v4', true)
  const two = revision(2, 'v2', false)
  return {
    documentId: 'doc_1',
    me: 'u_miriam',
    writable: true,
    selectedId: null,
    annotations: [item('ann_11'), item('ann_12'), item('ann_25', { kind: 'change', change: { revision: 4 } } as Partial<AnnotationView>)],
    round: { review: null },
    revisions: {
      revisions: [two, revision(3, 'v3', false), four],
      listFailed: false,
      shown: current ? four : two,
      current: four,
      isCurrent: current,
      view,
      openFailed: false,
      fileUrl: current ? '/api/documents/doc_1/file' : '/api/documents/doc_1/file?versionId=v2',
      items: (annotations: readonly AnnotationView[]) => annotations,
      openRevision: vi.fn(),
      backToCurrent: vi.fn(),
      reload: vi.fn(async () => {}),
    },
    revisionChanges: {
      changes: {
        comparisons: [{ state, olderDocumentId: 'doc_0', olderVersionId: 'v3', pickedBy: null }],
        answers: [{ annotationId: 'ann_11', state: 'changed_here', placed: null }],
        revision: { number: 4, olderNumber: 3, uploadedBy: null, uploadedByName: null, uploadedAt: null },
        bulkNotes: [],
      },
      state,
      lensOn: true,
      toggleLens: vi.fn(),
      align: vi.fn(),
      refresh: vi.fn(async () => null),
    },
  } as unknown as DocumentReview
}

const host = (review: DocumentReview, drawing = true, page = 1) =>
  renderHook(() => useRevisionsInReview(review, { drawing, name: 'Level 2.pdf', page, open: vi.fn(), minutesOf: () => null }))

describe('the revisions on a drawing (v7, v11, v14, v15)', () => {
  it('shows the current file with the revisions menu, the changes chip and the segment', () => {
    const { result } = host(reviewOf())
    expect(result.current.src).toBe('/api/documents/doc_1/file')
    expect(result.current.menu).not.toBeNull()
    expect(result.current.changes).not.toBeNull()
    expect(result.current.corner).not.toBeNull()
    expect(result.current.panel).toBeNull()
  })

  it('lays the revision before over the sheet while B is held, without reloading the sheet, and lifts it when let go', async () => {
    const { result } = host(reviewOf())
    await waitFor(() => expect(opened.files).toContainEqual({ id: 'doc_0', versionId: 'v3', filename: 'Level 2.pdf' }))
    expect(result.current.underlay(1)).toBeNull()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }))
    })
    await waitFor(() => expect(result.current.underlay(1)).not.toBeNull())
    expect(result.current.src).toBe('/api/documents/doc_1/file')
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'b' }))
    })
    expect(result.current.underlay(1)).toBeNull()
  })

  it('opens the two under the slider from beside the segment, on the page in view', async () => {
    const { result } = host(reviewOf(), true, 2)
    const corner = render(<>{result.current.corner}</>)
    await userEvent.click(corner.getByTestId('revision-swipe'))

    expect(compared.calls).toEqual([
      [
        { id: 'doc_0', versionId: 'v3', filename: 'Level 2.pdf', label: 'Revision 3' },
        { id: 'doc_1', filename: 'Level 2.pdf', label: 'Revision 4' },
        [],
        { page: 2, mode: 'swipe' },
      ],
    ])
  })

  it('opens an older revision read-only, with its own panel and neither the chip nor the segment', () => {
    const view = { revision: revision(2, 'v2', false), review: null, items: [], asOf: '2026-11-06T09:00:00.000Z' }
    const { result } = host(reviewOf({ current: false, view }))
    expect(result.current.current).toBe(false)
    expect(result.current.src).toBe('/api/documents/doc_1/file?versionId=v2')
    expect(result.current.changes).toBeNull()
    expect(result.current.corner).toBeNull()
    expect(result.current.panel).not.toBeNull()
  })

  it('offers no peek while the revisions could not be aligned', () => {
    const { result } = host(reviewOf({ state: 'failed' }))
    expect(result.current.corner).toBeNull()
  })

  it('leaves a file that is no drawing as it was', () => {
    const { result } = host(reviewOf(), false)
    expect(result.current.menu).toBeNull()
    expect(result.current.changes).toBeNull()
  })
})

describe('the lens in the list (v11)', () => {
  it('keeps what the revision touched and counts the rest apart, only on the current revision', () => {
    const review = reviewOf()
    const split = lensOf(review, review.annotations)
    expect(split?.inLens.map((annotation) => annotation.id)).toEqual(['ann_11', 'ann_25'])
    expect(split?.also.map((annotation) => annotation.id)).toEqual(['ann_12'])
    expect(lensOf(reviewOf({ current: false }), review.annotations)).toBeNull()
  })

  it('says what the revision did where an item asked for a change', () => {
    const review = reviewOf()
    expect(carriedOf(review, item('ann_11'))?.key).toBe('changedHere')
    expect(carriedOf(review, item('ann_12'))).toBeNull()
    expect(carriedOf(reviewOf({ current: false }), item('ann_11'))).toBeNull()
  })
})
