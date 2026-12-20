/**
 * @vitest-environment node
 *
 * The agent's model query is the person's query run as the person, and the one
 * thing it adds is the feature event the product's usage map counts it by.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/feature-flags', () => ({
  FEATURE_FLAGS: { ifcModels: 'ifc-models' },
  isFeatureEnabled: vi.fn().mockReturnValue(true),
  isIfcModelsEnabled: vi.fn().mockReturnValue(true),
}))

vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn(async () => ({ role: 'project-admin' })),
}))

vi.mock('@/lib/documents/repository', async () => {
  const { makeDocument } = await import('@/test-utils/db-fixtures')
  return {
    findDocumentInOrg: vi.fn(async (documentId: string) =>
      makeDocument({ id: documentId, projectId: 'project-a', fileId: 'file-1' })
    ),
  }
})

vi.mock('./repository', () => ({
  findBimModelById: vi.fn(async (modelId: string) => ({
    id: modelId,
    documentId: 'doc-a',
    projectId: 'project-a',
    filename: 'Haus-A.ifc',
    status: 'ready',
    schemaVersion: 'IFC4',
    elementCount: 10,
    errorMessage: null,
    summary: null,
    updatedAt: new Date('2026-05-04T00:00:00.000Z'),
  })),
  findBimModelByDocument: vi.fn(),
  listBimModels: vi.fn().mockResolvedValue([]),
  listBimCheckConfirmations: vi.fn().mockResolvedValue([]),
  upsertBimCheckConfirmation: vi.fn(),
  deleteBimCheckConfirmation: vi.fn(),
}))

vi.mock('./query', () => ({ runBimQuery: vi.fn() }))

const captureServer = vi.fn()
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: (...args: unknown[]) => captureServer(...args) }))

import { runAsActingSession } from '@/lib/agent-api/acting-session'
import { queryAccessibleModel } from './model-service'
import { runBimQuery } from './query'

const SESSION = {
  userId: 'user-1',
  email: 'member@example.at',
  name: null,
  accessToken: 't',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: ['ifc-models'],
}

const OVERVIEW = { op: 'overview' } as Parameters<typeof queryAccessibleModel>[2]

const asAgent = <T>(fn: () => Promise<T>) => runAsActingSession(SESSION, fn, 'agent')

describe('the agent asks the model a question', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(runBimQuery).mockResolvedValue({ op: 'overview' } as Awaited<ReturnType<typeof runBimQuery>>)
  })

  it('reports the op and success, personless, with no model name or answer', async () => {
    await asAgent(() => queryAccessibleModel(SESSION, 'model-a', OVERVIEW))

    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(captureServer).toHaveBeenCalledWith({
      event: 'bim_query_executed',
      distinctId: null,
      organizationId: 'org-1',
      properties: { kind: 'overview', ok: true },
    })
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Haus-A')
  })

  it('reports a failed query as not ok and leaves the failure to the caller', async () => {
    vi.mocked(runBimQuery).mockRejectedValue(new Error('statement timeout'))

    await expect(asAgent(() => queryAccessibleModel(SESSION, 'model-a', OVERVIEW))).rejects.toThrow('statement timeout')

    expect(captureServer).toHaveBeenCalledWith(expect.objectContaining({ properties: { kind: 'overview', ok: false } }))
  })

  it('reports nothing when no query ran: the model is not one the caller may read', async () => {
    const { findBimModelById } = await import('./repository')
    vi.mocked(findBimModelById).mockResolvedValueOnce(null)

    await expect(asAgent(() => queryAccessibleModel(SESSION, 'model-a', OVERVIEW))).rejects.toThrow(/not found/i)

    expect(captureServer).not.toHaveBeenCalled()
  })

  it('counts a person’s own query as nothing: the event measures the agent', async () => {
    await queryAccessibleModel(SESSION, 'model-a', OVERVIEW)

    expect(captureServer).not.toHaveBeenCalled()
  })
})
