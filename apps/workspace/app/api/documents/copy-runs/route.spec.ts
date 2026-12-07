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
} from '@/lib/projects/document-copy-runs/service'
import { GET as getRun } from './[runId]/route'
import { POST as resolve } from './[runId]/resolve/route'
import { POST as undo } from './[runId]/undo/route'

describe('/api/documents/copy-runs', () => {
  beforeEach(() => vi.clearAllMocks())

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
})
