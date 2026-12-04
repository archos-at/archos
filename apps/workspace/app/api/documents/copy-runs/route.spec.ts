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
const DOC = '0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d'
const TARGET = '2d1c0b9a-8e7f-4c6b-ad4e-3f2a1b0c9d8e'

vi.mock('@/lib/projects/document-copy-runs/service', () => ({
  startDocumentCopyRun: vi.fn().mockResolvedValue({ id: 'run', status: 'copying' }),
  getDocumentCopyRun: vi.fn().mockResolvedValue({ id: 'run', status: 'copied' }),
  resolveDocumentCopyRun: vi.fn().mockResolvedValue({ id: 'run', status: 'copying' }),
  removeDocumentCopyRun: vi.fn().mockResolvedValue({ id: 'run', status: 'removing' }),
}))

import {
  getDocumentCopyRun,
  removeDocumentCopyRun,
  resolveDocumentCopyRun,
  startDocumentCopyRun,
} from '@/lib/projects/document-copy-runs/service'
import { POST as start } from './route'
import { GET as getRun } from './[runId]/route'
import { POST as resolve } from './[runId]/resolve/route'
import { POST as undo } from './[runId]/undo/route'

const post = (body: unknown) =>
  new Request('http://localhost/api/documents/copy-runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('/api/documents/copy-runs', () => {
  beforeEach(() => vi.clearAllMocks())

  it('POST starts one run for the chosen files and answers 202', async () => {
    const body = { documentIds: [DOC], folderId: TARGET }
    const res = await start(post(body), { params: Promise.resolve({}) })
    expect(res.status).toBe(202)
    expect(startDocumentCopyRun).toHaveBeenCalledWith(session, body)
  })

  it('POST takes folders as well, alone or beside files', async () => {
    const body = { documentIds: [], folderIds: [TARGET], folderId: null }
    const res = await start(post(body), { params: Promise.resolve({}) })
    expect(res.status).toBe(202)
    expect(startDocumentCopyRun).toHaveBeenCalledWith(session, body)
    expect((await start(post({ documentIds: [], folderIds: ['x'], folderId: null }), { params: Promise.resolve({}) })).status).toBe(400)
  })

  it('POST takes another shelf of the organization as the target and refuses a target it does not know', async () => {
    const params = { params: Promise.resolve({}) }
    for (const target of [{ scope: 'project', projectId: TARGET }, { scope: 'office_shelf' }, { scope: 'personal' }]) {
      const body = { documentIds: [DOC], folderId: null, target }
      expect((await start(post(body), params)).status).toBe(202)
      expect(startDocumentCopyRun).toHaveBeenLastCalledWith(session, body)
    }
    vi.mocked(startDocumentCopyRun).mockClear()
    for (const target of [{ scope: 'project' }, { scope: 'project', projectId: 'p1' }, { scope: 'organization' }]) {
      expect((await start(post({ documentIds: [DOC], folderId: null, target }), params)).status).toBe(400)
    }
    expect(startDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('POST refuses an empty selection and ids that are not ids', async () => {
    const params = { params: Promise.resolve({}) }
    expect((await start(post({ documentIds: [], folderId: null }), params)).status).toBe(400)
    expect((await start(post({ documentIds: [], folderIds: [], folderId: null }), params)).status).toBe(400)
    expect((await start(post({ documentIds: ['x'], folderId: null }), params)).status).toBe(400)
    expect((await start(post({ documentIds: [DOC] }), params)).status).toBe(400)
    expect(startDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('GET, resolve and undo hand the run id to the service, which keeps them to the requester', async () => {
    await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(getDocumentCopyRun).toHaveBeenCalledWith(session, RUN_ID)

    const answer = new Request('http://localhost/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ choices: [{ documentId: DOC, choice: 'replace' }] }),
    })
    expect((await resolve(answer, { params: Promise.resolve({ runId: RUN_ID }) })).status).toBe(202)
    expect(resolveDocumentCopyRun).toHaveBeenCalledWith(session, RUN_ID, { choices: [{ documentId: DOC, choice: 'replace' }] })

    const res = await undo(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(res.status).toBe(202)
    expect(removeDocumentCopyRun).toHaveBeenCalledWith(session, RUN_ID)
  })

  it('a run id that is not a uuid is a 404, never a database error', async () => {
    const res = await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: 'nope' }) })
    expect(res.status).toBe(404)
    expect(getDocumentCopyRun).not.toHaveBeenCalled()
  })
})
