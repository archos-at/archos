/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api/internal-envelope', () => ({
  requireVerifiedContext: vi.fn(),
  requirePinnedSession: vi.fn(),
}))
vi.mock('@/lib/project-intake/service', () => ({
  reportIntakeProgress: vi.fn(),
  finishIntakeReading: vi.fn(),
}))
vi.mock('@/lib/db/tenant-context', async (original) => ({
  ...(await original<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn((_scope: unknown, run: () => unknown) => run()),
}))
import { requirePinnedSession, requireVerifiedContext } from '@/lib/api/internal-envelope'
import type { AuthorizedSession } from '@/lib/auth/types'
import { withTenant } from '@/lib/db/tenant-context'
import { finishIntakeReading, reportIntakeProgress } from '@/lib/project-intake/service'
import { INTERNAL_INTAKE_RESPONSE_SCHEMAS } from '@/lib/project-intake/types'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { POST } from './route'

const SECRET = 'test-internal-token-intake'
const PROJECT = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const JOB = 'intake-job-1'
const SESSION = { userId: 'user_1', organizationId: 'org_1' } as Partial<AuthorizedSession> as AuthorizedSession
const CONTEXT = {
  organizationId: 'org_1',
  userId: 'user_1',
  projectId: PROJECT,
  conversationId: null,
  issuedAt: Date.now(),
  collectionScope: ['proj_main'],
} as Partial<VerifiedRequestContext> as VerifiedRequestContext

const post = (body: unknown, token = SECRET) =>
  POST(
    new Request('https://example.test/api/internal/project-intake', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-token': token },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(requireVerifiedContext).mockReturnValue(CONTEXT)
  vi.mocked(requirePinnedSession).mockResolvedValue(SESSION)
  vi.mocked(finishIntakeReading).mockResolvedValue({ status: 'ready' })
  vi.mocked(reportIntakeProgress).mockResolvedValue({ filesOpened: 2 })
})

afterEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', undefined)
})

describe('POST /api/internal/project-intake', () => {
  it('needs the internal token', async () => {
    expect((await post({ op: 'progress', jobId: JOB, filesOpened: [] }, 'wrong')).status).toBe(403)
    expect(reportIntakeProgress).not.toHaveBeenCalled()
  })

  it('reports progress for the envelope’s project, as its pinned session, in its tenant', async () => {
    const response = await post({ op: 'progress', jobId: JOB, filesOpened: ['Einreichplan.pdf'] })

    expect(response.status).toBe(200)
    INTERNAL_INTAKE_RESPONSE_SCHEMAS.progress.parse(await response.json())
    expect(reportIntakeProgress).toHaveBeenCalledWith(SESSION, PROJECT, JOB, ['Einreichplan.pdf'])
    expect(requirePinnedSession).toHaveBeenCalledWith(CONTEXT)
    expect(withTenant).toHaveBeenCalledWith({ organizationId: 'org_1' }, expect.any(Function))
  })

  it('finishes a reading', async () => {
    const finished = await post({ op: 'finish', jobId: JOB, summary: 'Gelesen.', documentsRead: ['Einreichplan.pdf'], traceId: 't-1' })
    expect(await finished.json()).toEqual({ status: 'ready' })
    expect(finishIntakeReading).toHaveBeenCalledWith(SESSION, PROJECT, JOB, {
      summary: 'Gelesen.',
      documentsRead: ['Einreichplan.pdf'],
      traceId: 't-1',
    })
  })

  it('refuses a body that names a project, and the operations that moved to the MCP door', async () => {
    expect((await post({ op: 'progress', jobId: JOB, filesOpened: [], projectId: 'other' })).status).toBe(400)
    expect((await post({ op: 'delete', jobId: JOB })).status).toBe(400)
    expect((await post({ op: 'needs', jobId: JOB })).status).toBe(400)
    expect((await post({ op: 'record', jobId: JOB, values: [] })).status).toBe(400)
    expect((await post({ op: 'withdraw', jobId: JOB, keys: ['k'] })).status).toBe(400)
    expect(reportIntakeProgress).not.toHaveBeenCalled()
    expect(finishIntakeReading).not.toHaveBeenCalled()
  })

  it('answers a typed 422 for a run outside a project', async () => {
    vi.mocked(requireVerifiedContext).mockReturnValue({ ...CONTEXT, projectId: null } as Partial<VerifiedRequestContext> as VerifiedRequestContext)
    const response = await post({ op: 'progress', jobId: JOB, filesOpened: [] })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ details: { reason: 'no-project' } })
  })
})
