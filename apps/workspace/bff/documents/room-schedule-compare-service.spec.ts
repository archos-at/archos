/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { NotFoundError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))

import { getAccessibleDocument } from './access'
import { compareRoomSchedule } from './room-schedule-compare-service'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'a@b.test' } as AuthorizedSession
const PLAN_ID = '2f1c6e0e-4f0a-4c53-9a3e-0f2b7d8f6a11'
const LIST_ID = '7b0d7f58-5a1e-4b8e-9d0c-3c1f2a4b5c6d'

const doc = (overrides: Partial<Document>): Document =>
  ({
    id: PLAN_ID,
    filename: 'Grundriss_EG.pdf',
    collectionName: 'proj_abc',
    scope: 'project',
    projectId: 'p1',
    folderId: null,
    lifecycle: 'active',
    authoredBy: 'user',
    publishedVersionId: null,
    status: 'completed',
    screeningOutcome: 'clean',
    contentHash: 'h',
    screenedHash: 'h',
    createdBy: 'user-1',
    ...overrides,
  }) as Document

const PLAN = doc({})
const LIST = doc({ id: LIST_ID, filename: 'Raumbuch.xlsx' })

const ROOM = {
  source: PLAN_ID,
  page: 1,
  box: [0.1, 0.2, 0.05, 0.03],
  number: '1.01',
  name: 'Büro',
  area: 12.4,
  area_text: '12,40 m²',
  finish: null,
  lines: ['1.01', 'Büro', '12,40 m²'],
}
const ROW = { row: 3, sheet: null, page: null, number: '1.01', name: 'Büro', area: 14.2, area_text: '14.2', finish: null }
const COMPARISON = {
  tolerance: { share: 0.005, floor_m2: 0.05 },
  columns: { number: 'Raum-Nr.', name: 'Bezeichnung', area: 'Fläche' },
  ignored_columns: [],
  schedule_rows: 1,
  counts: { matches: 0, differs: 1, undecided: 0, only_in_plan: 0, only_in_schedule: 0 },
  rooms: [
    {
      status: 'differs',
      matched_by: 'number',
      checks: { number: 'matches', name: 'matches', area: 'differs', finish: 'not_compared' },
      area_difference: -1.8,
      plan: ROOM,
      row: ROW,
    },
  ],
  only_in_plan: [],
  only_in_schedule: [],
  ambiguous: [],
  unread: [],
}

const mockFetch = vi.fn()

function documentsById(...docs: Document[]) {
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
    const found = docs.find((d) => d.id === id)
    if (!found) throw new NotFoundError()
    return found
  })
}

const body = { plans: [{ documentId: PLAN_ID, pages: [1] }], scheduleId: LIST_ID }

describe('compareRoomSchedule', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
    mockFetch.mockResolvedValue(new Response(JSON.stringify(COMPARISON), { status: 200 }))
    vi.mocked(getAccessibleDocument).mockReset()
    documentsById(PLAN, LIST)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('reads every file with read access, sends ids, names and pages, and names each source in the answer', async () => {
    const result = await compareRoomSchedule(session, 'p1', body)

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, PLAN_ID, 'read')
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, LIST_ID, 'read')
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('http://backend:8000/v1/collections/proj_abc/room-schedule-compare')
    expect(JSON.parse(init.body)).toEqual({
      plans: [{ document_id: PLAN_ID, file_name: 'Grundriss_EG.pdf', pages: [1] }],
      schedule: { document_id: LIST_ID, file_name: 'Raumbuch.xlsx' },
    })
    expect(result.rooms[0].checks.area).toBe('differs')
    expect(result.documents).toEqual({ [PLAN_ID]: 'Grundriss_EG.pdf', [LIST_ID]: 'Raumbuch.xlsx' })
  })

  it('refuses a file of another project as not found', async () => {
    documentsById(PLAN, doc({ id: LIST_ID, filename: 'Raumbuch.xlsx', projectId: 'p2' }))

    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 404 })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('refuses a held file as not found', async () => {
    documentsById(PLAN, doc({ id: LIST_ID, filename: 'Raumbuch.xlsx', screeningOutcome: 'quarantined' }))

    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 404 })
  })

  it('refuses a plan that is not a PDF and a list that is no table', async () => {
    documentsById(doc({ filename: 'Grundriss.dwg' }), LIST)
    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 422 })

    documentsById(PLAN, doc({ id: LIST_ID, filename: 'Raumbuch.docx' }))
    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 422 })
  })

  it('refuses the same file as plan and list', async () => {
    await expect(
      compareRoomSchedule(session, 'p1', { plans: [{ documentId: PLAN_ID }], scheduleId: PLAN_ID })
    ).rejects.toMatchObject({ status: 400 })
  })

  it('refuses files across collections and a restricted folder', async () => {
    documentsById(PLAN, doc({ id: LIST_ID, filename: 'Raumbuch.xlsx', collectionName: 'proj_other' }))
    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 400 })
  })

  it('says a schedule the backend does not find is not stored yet, and an answer it cannot read is upstream', async () => {
    mockFetch.mockResolvedValueOnce(new Response('{}', { status: 404 }))
    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 409 })

    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ rooms: 'no' }), { status: 200 }))
    await expect(compareRoomSchedule(session, 'p1', body)).rejects.toMatchObject({ status: 502 })
  })
})
