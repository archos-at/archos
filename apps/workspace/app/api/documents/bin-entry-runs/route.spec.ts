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
const PROJECT = '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7'
vi.mock('@/lib/projects/bin-entry-runs/service', () => ({
  startBinEntryRun: vi.fn().mockResolvedValue({ id: 'run', status: 'running' }),
  getBinEntryRun: vi.fn().mockResolvedValue({ id: 'run', status: 'done' }),
}))

import { getBinEntryRun, startBinEntryRun } from '@/lib/projects/bin-entry-runs/service'
import { POST as start } from './route'
import { GET as getRun } from './[runId]/route'

const post = (body: unknown) =>
  new Request('http://localhost/api/documents/bin-entry-runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const none = { params: Promise.resolve({}) }

describe('/api/documents/bin-entry-runs', () => {
  beforeEach(() => vi.clearAllMocks())

  it('POST refuses a restore of nothing, a project bin without its project, and ids that are not entry ids', async () => {
    expect((await start(post({ scope: 'office_shelf', kind: 'restore', folderIds: [] }), none)).status).toBe(400)
    expect((await start(post({ scope: 'project', kind: 'purge' }), none)).status).toBe(400)
    expect((await start(post({ scope: 'office_shelf', projectId: PROJECT, kind: 'purge' }), none)).status).toBe(400)
    expect((await start(post({ scope: 'office_shelf', kind: 'restore', folderIds: ['nope'] }), none)).status).toBe(400)
    expect(startBinEntryRun).not.toHaveBeenCalled()
  })

  it('GET of a run hands its id to the service, which keeps it to the requester; a non-uuid is a 404', async () => {
    await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: RUN_ID }) })
    expect(getBinEntryRun).toHaveBeenCalledWith(session, RUN_ID)
    const res = await getRun(new Request('http://localhost/x'), { params: Promise.resolve({ runId: 'nope' }) })
    expect(res.status).toBe(404)
    expect(getBinEntryRun).toHaveBeenCalledTimes(1)
  })
})
