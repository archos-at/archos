/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    email: 'a@b.test',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'admin',
    permissions: [],
    accessToken: '',
    name: null,
    featureFlags: null,
  }),
}))
vi.mock('@/lib/documents/document-listing', () => ({
  probeProjectDocumentNames: vi.fn(),
}))
vi.mock('@/lib/office-shelf/service', () => ({ probeOfficeShelfDocumentNames: vi.fn() }))
import { probeProjectDocumentNames } from '@/lib/documents/document-listing'
import { probeOfficeShelfDocumentNames } from '@/lib/office-shelf/service'
import {
  NAME_PROBE_PATH,
  createDocumentNameProbeClient,
} from '@/lib/documents/name-probe-client'
import { NAME_PROBE_MAX_NAMES, type DocumentNameMatch } from '@/lib/documents/name-probe-types'
import { POST as probeProject } from './route'

const handlers: Record<string, (request: Request) => Promise<Response>> = {
  [NAME_PROBE_PATH]: (request) => probeProject(request, { params: Promise.resolve({}) }),
}

const client = createDocumentNameProbeClient(async (path, init) => {
  const handler = handlers[path]
  if (!handler) throw new Error(`no route for ${path}`)
  return handler(new Request(new URL(path, 'https://grid.test'), init))
})

const MATCH: DocumentNameMatch = {
  id: 'doc_1',
  filename: 'EG.pdf',
  displayName: null,
  fileSize: 10,
  contentHash: null,
  status: 'completed',
  folderId: null,
  authoredBy: 'user',
  lifecycle: 'archived',
}

beforeEach(() => {
  vi.mocked(probeProjectDocumentNames).mockResolvedValue([MATCH])
  vi.mocked(probeOfficeShelfDocumentNames).mockResolvedValue([MATCH])
})

describe('POST /api/documents/name-matches', () => {
  it('refuses a probe longer than a folder drop can be', async () => {
    const names = Array.from({ length: NAME_PROBE_MAX_NAMES + 1 }, (_, i) => `f${i}.pdf`)
    const response = await probeProject(
      new Request(`https://grid.test${NAME_PROBE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: 'proj_1', names }),
      }),
      { params: Promise.resolve({}) },
    )
    expect(response.status).toBe(400)
    expect(probeProjectDocumentNames).not.toHaveBeenCalled()
  })

  it('splits a pick past the cap into probes the route accepts, one match per document', async () => {
    const names = Array.from({ length: NAME_PROBE_MAX_NAMES + 5 }, (_, i) => `f${i}.pdf`)
    expect(await client.project('proj_1', names)).toEqual([MATCH])
    const batches = vi.mocked(probeProjectDocumentNames).mock.calls.map(([, , batch]) => batch.length)
    expect(batches).toEqual([NAME_PROBE_MAX_NAMES, 5])
  })
})
