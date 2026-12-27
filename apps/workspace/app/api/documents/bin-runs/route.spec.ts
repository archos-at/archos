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

vi.mock('@/lib/projects/document-bin-runs/service', () => ({
  documentBinTerms: vi.fn().mockReturnValue({ restorableUntil: '2026-12-16T09:00:00.000Z' }),
  startDocumentBinRun: vi.fn().mockResolvedValue({ id: 'run', status: 'binning' }),
  getDocumentBinRun: vi.fn().mockResolvedValue({ id: 'run', status: 'binned' }),
  restoreDocumentBinRun: vi.fn().mockResolvedValue({ id: 'run', status: 'restoring' }),
}))

import { startDocumentBinRun } from '@/lib/projects/document-bin-runs/service'
import { POST as start } from './route'

const post = (body: unknown) =>
  new Request('http://localhost/api/documents/bin-runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('/api/documents/bin-runs', () => {
  beforeEach(() => vi.clearAllMocks())

  it('POST refuses an empty selection and ids that are not document ids', async () => {
    expect((await start(post({ documentIds: [] }), { params: Promise.resolve({}) })).status).toBe(400)
    expect((await start(post({ documentIds: [], folderIds: [] }), { params: Promise.resolve({}) })).status).toBe(400)
    expect((await start(post({ documentIds: ['not-an-id'] }), { params: Promise.resolve({}) })).status).toBe(400)
    expect(startDocumentBinRun).not.toHaveBeenCalled()
  })
})
