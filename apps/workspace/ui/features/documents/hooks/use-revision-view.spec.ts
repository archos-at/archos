import { describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { act, renderHook, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import type { AnnotationView } from '@/lib/annotations/types'
import type { SheetRevision, SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import { useRevisionUpload } from './use-revision-upload'
import { useRevisionView } from './use-revision-view'

const revision = (number: number, current = false): SheetRevision => ({
  versionId: `v${number}`,
  number,
  current,
  titleBlock: { code: String.fromCharCode(64 + number), issuedOn: null },
  uploadedBy: 'user_anna',
  uploadedByName: 'Anna Berger',
  uploadedAt: '2026-11-06T09:00:00.000Z',
  currentFrom: '2026-11-06T09:00:00.000Z',
  note: null,
  review: null,
  brought: { changes: 0, correctionsDone: 0 },
})

const REVISIONS = [revision(4, true), revision(3), revision(2)]

const OLDER: SheetRevisionView = {
  documentId: 'doc-1',
  revision: REVISIONS[2],
  currentNumber: 4,
  replacedAt: '2026-11-27T10:00:00.000Z',
  asOf: '2026-12-15T10:00:00.000Z',
  review: null,
  items: [{ annotationId: 'a1', number: 1, state: 'closed', closedHow: 'resolved', closedInRevision: 3 }],
}

const annotations = [
  { id: 'a1', number: 1, kind: 'defect', status: 'resolved', authorKind: 'person', closedAt: '2026-11-30T10:00:00Z', replies: [], canEdit: true, canDelete: true },
  { id: 'b9', number: 9, kind: 'defect', status: 'open', authorKind: 'person', closedAt: null, replies: [], canEdit: true, canDelete: true },
] as unknown as AnnotationView[]

const serveRevisions = () =>
  server.use(
    http.get('/api/documents/doc-1/revisions', () => HttpResponse.json({ documentId: 'doc-1', revisions: REVISIONS, nextCursor: null })),
    http.get('/api/documents/doc-1/revisions/v2', () => HttpResponse.json(OLDER))
  )

describe('useRevisionView', () => {
  it('shows the current revision, writable, until an older one is opened', async () => {
    serveRevisions()
    const { result } = renderHook(() => useRevisionView('doc-1'))
    await waitFor(() => expect(result.current.revisions).toHaveLength(3))
    expect(result.current).toMatchObject({ isCurrent: true, mode: { readOnly: false, canMeasure: true }, fileUrl: '/api/documents/doc-1/file' })
    expect(result.current.shown?.number).toBe(4)
    expect(result.current.items(annotations)).toBe(annotations)
  })

  it('opens an older revision read-only with measuring on, draws its file and lists that time’s items, and goes back', async () => {
    serveRevisions()
    const { result } = renderHook(() => useRevisionView('doc-1'))
    await waitFor(() => expect(result.current.current?.number).toBe(4))
    act(() => result.current.openRevision('v2'))
    expect(result.current).toMatchObject({ isCurrent: false, mode: { readOnly: true, canMeasure: true }, fileUrl: '/api/documents/doc-1/file?versionId=v2' })
    expect(result.current.shown?.number).toBe(2)
    await waitFor(() => expect(result.current.view?.revision.number).toBe(2))
    const items = result.current.items(annotations)
    expect(items.map((item) => [item.id, item.status, item.canEdit])).toEqual([['a1', 'resolved', false]])
    act(() => result.current.backToCurrent())
    expect(result.current).toMatchObject({ isCurrent: true, view: null, mode: { readOnly: false } })
  })

  it('stays on the current revision when its own row is opened', async () => {
    serveRevisions()
    const { result } = renderHook(() => useRevisionView('doc-1'))
    await waitFor(() => expect(result.current.current?.number).toBe(4))
    act(() => result.current.openRevision('v4'))
    expect(result.current.isCurrent).toBe(true)
  })
})

describe('useRevisionUpload', () => {
  const file = new File(['%PDF'], 'A-102.pdf', { type: 'application/pdf' })
  const older = { reason: 'older_title_block', file: { code: 'B', issuedOn: '2026-11-06' }, current: { code: 'C', issuedOn: '2026-11-27', number: 3 } }
  const landed = { documentId: 'doc-1', unchanged: false, revision: { ...revision(4, true), uploadedAt: '2026-12-15T09:00:00.000Z' } }

  it('holds an older file for a yes, then uploads it anyway and says which revision landed and until when the review runs', async () => {
    const sent: string[] = []
    const run = vi.fn(async (_path: string, init?: RequestInit) => {
      const choice = String((init?.body as FormData).get('olderRevision'))
      sent.push(choice)
      return choice === 'warn'
        ? Response.json({ error: 'older', code: 'CONFLICT', details: older }, { status: 409 })
        : Response.json(landed, { status: 201 })
    })
    const onUploaded = vi.fn()
    const { result } = renderHook(() => useRevisionUpload({ documentId: 'doc-1', reviewDueOn: '2026-12-22', onUploaded, run }))
    await act(() => result.current.upload(file))
    expect(result.current.older).toEqual(older)
    expect(result.current.note).toBeNull()
    expect(onUploaded).not.toHaveBeenCalled()
    await act(() => result.current.uploadAnyway())
    expect(sent).toEqual(['warn', 'accept'])
    expect(result.current.older).toBeNull()
    expect(result.current.note).toEqual({ kind: 'uploaded', number: 4, day: '2026-12-15', reviewDueOn: '2026-12-22' })
    expect(onUploaded).toHaveBeenCalledWith(landed)
  })

  it('drops the held file on Cancel without uploading it', async () => {
    const run = vi.fn(async () => Response.json({ error: 'older', code: 'CONFLICT', details: older }, { status: 409 }))
    const { result } = renderHook(() => useRevisionUpload({ documentId: 'doc-1', reviewDueOn: null, run }))
    await act(() => result.current.upload(file))
    act(() => result.current.cancel())
    expect(result.current.older).toBeNull()
    expect(run).toHaveBeenCalledOnce()
  })

  it('says when the file is the current revision as it stands', async () => {
    const run = vi.fn(async () => Response.json({ ...landed, unchanged: true }, { status: 201 }))
    const { result } = renderHook(() => useRevisionUpload({ documentId: 'doc-1', reviewDueOn: null, run }))
    await act(() => result.current.upload(file))
    expect(result.current.note).toEqual({ kind: 'unchanged', number: 4 })
  })

  it('says it failed on any other refusal', async () => {
    const run = vi.fn(async () => Response.json({ error: 'nope' }, { status: 403 }))
    const { result } = renderHook(() => useRevisionUpload({ documentId: 'doc-1', reviewDueOn: null, run }))
    await act(() => result.current.upload(file))
    expect(result.current.note).toEqual({ kind: 'failed' })
  })
})
