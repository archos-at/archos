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
const FOLDER = '1c0b9a8d-7e6f-4b5a-9c3d-2e1f0a9b8c7d'
const TARGET = '2d1c0b9a-8e7f-4c6b-ad4e-3f2a1b0c9d8e'

vi.mock('@/lib/projects/document-move-runs/service', () => ({
  startDocumentMoveRun: vi.fn().mockResolvedValue({ id: 'run', status: 'moving' }),
  getDocumentMoveRun: vi.fn().mockResolvedValue({ id: 'run', status: 'moved' }),
  resolveDocumentMoveRun: vi.fn().mockResolvedValue({ id: 'run', status: 'moving' }),
  returnDocumentMoveRun: vi.fn().mockResolvedValue({ id: 'run', status: 'returning' }),
}))

import {
  getDocumentMoveRun,
  resolveDocumentMoveRun,
  returnDocumentMoveRun,
  startDocumentMoveRun,
} from '@/lib/projects/document-move-runs/service'
import { POST as start } from './route'
import { GET as getRun } from './[runId]/route'
import { POST as resolve } from './[runId]/resolve/route'
import { POST as undo } from './[runId]/undo/route'

const post = (body: unknown) =>
  new Request('http://localhost/api/documents/move-runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('/api/documents/move-runs', () => {
  beforeEach(() => vi.clearAllMocks())

  it('POST starts one run for files and folders together and answers 202', async () => {
    const body = {
      items: [
        { kind: 'folder', id: FOLDER },
        { kind: 'document', id: DOC },
      ],
      folderId: TARGET,
    }
    const res = await start(post(body), { params: Promise.resolve({}) })
    expect(res.status).toBe(202)
    expect(startDocumentMoveRun).toHaveBeenCalledWith(session, body)
  })

  it('POST refuses an empty selection, an unknown kind and ids that are not ids', async () => {
    const params = { params: Promise.resolve({}) }
    expect((await start(post({ items: [], folderId: null }), params)).status).toBe(400)
    expect((await start(post({ items: [{ kind: 'project', id: DOC }], folderId: null }), params)).status).toBe(400)
    expect((await start(post({ items: [{ kind: 'document', id: 'x' }], folderId: null }), params)).status).toBe(400)
    expect(startDocumentMoveRun).not.toHaveBeenCalled()
  })

  it('GET, resolve and undo hand the run id to the service, which keeps them to the requester', async () => {
    await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(getDocumentMoveRun).toHaveBeenCalledWith(session, RUN_ID)

    const answer = new Request('http://localhost/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ choices: [{ documentId: DOC, choice: 'keep_both' }] }),
    })
    expect((await resolve(answer, { params: Promise.resolve({ runId: RUN_ID }) })).status).toBe(202)
    expect(resolveDocumentMoveRun).toHaveBeenCalledWith(session, RUN_ID, { choices: [{ documentId: DOC, choice: 'keep_both' }] })

    const res = await undo(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(res.status).toBe(202)
    expect(returnDocumentMoveRun).toHaveBeenCalledWith(session, RUN_ID)
  })

  it('a run id that is not a uuid is a 404, never a database error', async () => {
    const res = await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: 'nope' }) })
    expect(res.status).toBe(404)
    expect(getDocumentMoveRun).not.toHaveBeenCalled()
  })
})
