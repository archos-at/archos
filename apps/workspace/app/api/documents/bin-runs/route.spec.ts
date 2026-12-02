/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = {
  userId: 'user_01JCX0R4D8M2W6YB3N5Q7T9V1A',
  organizationId: 'org_1',
  email: 'lena@example.test',
  role: 'member',
  permissions: [] as string[],
}

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockImplementation(async () => session),
  authzErrorResponse: vi.fn().mockReturnValue(null),
}))

const RUN_ID = '6f1c2b8e-3d4a-4e5f-9a7b-1c2d3e4f5a6b'
const DOC_A = '0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d'
const DOC_B = '1c0b9a8d-7e6f-4b5a-9c3d-2e1f0a9b8c7d'

vi.mock('@/lib/projects/document-bin-runs/service', () => ({
  documentBinTerms: vi.fn().mockReturnValue({ restorableUntil: '2026-12-16T09:00:00.000Z' }),
  startDocumentBinRun: vi.fn().mockResolvedValue({ id: 'run', status: 'binning' }),
  getDocumentBinRun: vi.fn().mockResolvedValue({ id: 'run', status: 'binned' }),
  restoreDocumentBinRun: vi.fn().mockResolvedValue({ id: 'run', status: 'restoring' }),
}))

import { getDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/service'
import { GET as getTerms, POST as start } from './route'
import { GET as getRun } from './[runId]/route'
import { POST as restore } from './[runId]/restore/route'

const post = (body: unknown) =>
  new Request('http://localhost/api/documents/bin-runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('/api/documents/bin-runs', () => {
  beforeEach(() => vi.clearAllMocks())

  it('POST starts a run for the session with the selected ids and answers 202', async () => {
    const res = await start(post({ documentIds: [DOC_A, DOC_B] }), { params: Promise.resolve({}) })
    expect(res.status).toBe(202)
    expect((await res.json()).status).toBe('binning')
    expect(startDocumentBinRun).toHaveBeenCalledWith(session, { documentIds: [DOC_A, DOC_B], folderIds: [] })
  })

  it('POST refuses an empty selection and ids that are not document ids', async () => {
    expect((await start(post({ documentIds: [] }), { params: Promise.resolve({}) })).status).toBe(400)
    expect((await start(post({ documentIds: [], folderIds: [] }), { params: Promise.resolve({}) })).status).toBe(400)
    expect((await start(post({ documentIds: ['not-an-id'] }), { params: Promise.resolve({}) })).status).toBe(400)
    expect(startDocumentBinRun).not.toHaveBeenCalled()
  })

  it('POST takes folders beside the files, and folders alone', async () => {
    await start(post({ folderIds: [DOC_A] }), { params: Promise.resolve({}) })
    expect(startDocumentBinRun).toHaveBeenCalledWith(session, { documentIds: [], folderIds: [DOC_A] })
  })

  it('GET answers until when a delete made now stays restorable', async () => {
    const res = await getTerms(new Request('http://localhost/api/documents/bin-runs'), { params: Promise.resolve({}) })
    expect(await res.json()).toEqual({ restorableUntil: '2026-12-16T09:00:00.000Z' })
  })

  it('GET of a run and its restore hand the run id to the service, which keeps them to the requester', async () => {
    await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(getDocumentBinRun).toHaveBeenCalledWith(session, RUN_ID)
    const res = await restore(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(res.status).toBe(202)
    expect(restoreDocumentBinRun).toHaveBeenCalledWith(session, RUN_ID)
  })

  it('a run id that is not a uuid is a 404, never a database error', async () => {
    const res = await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: 'nope' }) })
    expect(res.status).toBe(404)
    expect(getDocumentBinRun).not.toHaveBeenCalled()
  })
})
