/**
 * @vitest-environment node
 *
 * The agent's way to a building's BYTES.
 *
 * This route names the file of the raw `.ifc` in the file service to a caller
 * holding a service token and a person's signed request context, which makes it the most
 * consequential of the internal BIM routes. The assertions below are the
 * ones that keep it from being a wider door than the project's model list:
 * the same envelope, the same `ifc-models` gate, the same project + Archiv scope, the same refusal
 * to treat a model that is still extracting as one that can be read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: vi.fn() }))

vi.mock('@/lib/bim/repository', () => ({ listBimModels: vi.fn() }))
vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: vi.fn() }))

import { POST } from './route'
import { listBimModels, type BimModelHeader } from '@/lib/bim/repository'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { getRestrictedFolderIds } from '@/lib/authz/folder-access'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { buildRequestContextEnvelope, REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'

const PROJECT = '44444444-4444-4444-4444-444444444444'
const FILE = '55555555-5555-4555-8555-555555555555'

const model = (over: Partial<BimModelHeader> & Pick<BimModelHeader, 'id' | 'filename'>): BimModelHeader => ({
  documentId: `doc-${over.id}`,
  displayName: null,
  projectId: PROJECT,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: 12,
  errorMessage: null,
  summary: null,
  searchKeysIndexed: true,
  arrivedAt: new Date('2026-05-04T09:30:15.400Z'),
  updatedAt: new Date('2026-05-04T09:30:15.400Z'),
  extractedAt: null,
  newerVersion: null,
  ...over,
})

const NEW = model({ id: '11111111-1111-1111-1111-111111111111', filename: 'Haus-A_V3.ifc' })
const OLD = model({ id: '22222222-2222-2222-2222-222222222222', filename: 'Haus-A_V2.ifc' })

function envelopeHeaders(projectId: string | null = PROJECT) {
  const { header, signature } = buildRequestContextEnvelope(
    {
      organizationId: 'org-1',
      userId: 'user-1',
      projectId,
      conversationId: 'conv-1',
      collectionScope: [],
      issuedAt: Date.now(),
    },
    'test-token'
  )
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
  }
}

const post = (body: unknown, envelope: Record<string, string> = envelopeHeaders()): Promise<Response> =>
  POST(
    new Request('http://localhost/api/internal/bim/source', {
      method: 'POST',
      headers: { 'x-internal-token': 'test-token', 'Content-Type': 'application/json', ...envelope },
      body: JSON.stringify(body),
    })
  )

describe('POST /api/internal/bim/source', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(listBimModels).mockResolvedValue([NEW, OLD])
    vi.mocked(isOrgFeatureEnabled).mockResolvedValue(true)
    vi.mocked(findDocumentInOrg).mockResolvedValue({ id: 'doc-1', fileId: FILE } as never)
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue({ userId: 'user-1' } as AuthorizedSession)
  })

  describe('the signed request context', () => {
    const named = { organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' }

    it('names no file to the service token alone', async () => {
      expect((await post(named, {})).status).toBe(401)
      expect(listBimModels).not.toHaveBeenCalled()
    })

    it('names no file of an organization or a project the envelope does not name', async () => {
      expect((await post({ ...named, organizationId: 'org-2' })).status).toBe(400)
      expect((await post({ ...named, projectId: '33333333-3333-3333-3333-333333333333' })).status).toBe(400)
      expect((await post(named, envelopeHeaders(null))).status).toBe(400)
      expect(listBimModels).not.toHaveBeenCalled()
    })

    it('names no file to a person who is no longer a member of the office', async () => {
      vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(null)

      expect((await post(named)).status).toBe(403)
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })
  })

  it('names no file while the membership cannot be read', async () => {
    vi.mocked(resolvePinnedRequesterSessionStrict).mockRejectedValue(new Error('WorkOS 503'))

    expect((await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' })).status).toBe(500)
    expect(findDocumentInOrg).not.toHaveBeenCalled()
  })

  it('names the file of the named model, and nothing else about where its bytes are', async () => {
    const response = await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.resolved).toBe(true)
    expect(body.model).toMatchObject({ filename: 'Haus-A_V3.ifc', modelId: NEW.id })
    expect(body.model.updatedAt).toBe('2026-05-04T09:30:15.400Z')
    expect(body.source).toEqual({ fileId: FILE })
    expect(findDocumentInOrg).toHaveBeenCalledWith(NEW.documentId, 'org-1', expect.anything())
  })

  describe('the ifc-models feature flag', () => {
    it('refuses when the organization does not have the feature', async () => {
      vi.mocked(isOrgFeatureEnabled).mockResolvedValue(false)

      const response = await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' })

      expect(response.status).toBe(403)
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })
  })

  describe('what it will not resolve', () => {
    it('scopes the model list to the conversation’s project and the Archiv', async () => {
      await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' })

      expect(vi.mocked(listBimModels).mock.calls[0][1]).toMatchObject({
        projectId: PROJECT,
        includeOfficeShelf: true,
      })
    })

    it('refuses a body that names neither a project nor a model', async () => {
      const response = await post({ organizationId: 'org-1', modelName: 'V3' })

      expect(response.status).toBe(400)
      expect(listBimModels).not.toHaveBeenCalled()
    })

    it('reports an ambiguous name rather than picking one', async () => {
      const body = await (await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'Haus-A' })).json()

      expect(body).toMatchObject({ resolved: false, reason: 'ambiguous' })
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })

    it('reports a model that is still being read as not ready, not as absent', async () => {
      vi.mocked(listBimModels).mockResolvedValue([model({ ...NEW, status: 'extracting' })])

      const body = await (await post({ organizationId: 'org-1', projectId: PROJECT })).json()

      expect(body).toMatchObject({ resolved: false, reason: 'not_ready' })
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })

    it('says a model that could not be read is broken, never that it is still being read', async () => {
      const failed = model({ ...NEW, status: 'failed' })
      vi.mocked(listBimModels).mockResolvedValueOnce([failed])
      const alone = await (await post({ organizationId: 'org-1', projectId: PROJECT })).json()
      vi.mocked(listBimModels).mockResolvedValueOnce([failed, model({ ...OLD, projectId: null })])
      const besideTheOffice = await (await post({ organizationId: 'org-1', projectId: PROJECT })).json()

      expect(alone).toMatchObject({ resolved: false, reason: 'not_ready' })
      expect(alone.message).toContain('konnte kein IFC-Modell gelesen werden')
      expect(besideTheOffice).toMatchObject({ resolved: false, reason: 'not_ready' })
      expect(besideTheOffice.message).toContain('could not be read')
    })

    it('reports a modelId whose extraction has not finished as not ready', async () => {
      vi.mocked(listBimModels).mockResolvedValue([model({ ...NEW, status: 'extracting' }), OLD])

      const body = await (
        await post({ organizationId: 'org-1', projectId: PROJECT, modelId: NEW.id })
      ).json()

      expect(body).toMatchObject({ resolved: false, reason: 'not_ready' })
      expect(body.message).toContain('wird derzeit verarbeitet')
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })

    it('leaves every restricted folder out of the model list', async () => {
      vi.mocked(getRestrictedFolderIds).mockResolvedValueOnce(['folder-verwaltung'])

      await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' })

      expect(getRestrictedFolderIds).toHaveBeenCalledWith('org-1', PROJECT)
      expect(vi.mocked(listBimModels).mock.calls[0][1]).toMatchObject({ hiddenFolderIds: ['folder-verwaltung'] })
    })

    it('404s the modelId of a model filed under a restricted folder, and names no file', async () => {
      vi.mocked(getRestrictedFolderIds).mockResolvedValueOnce(['folder-verwaltung'])
      vi.mocked(listBimModels).mockImplementation(async (_org, options) =>
        options?.hiddenFolderIds?.includes('folder-verwaltung') ? [OLD] : [NEW, OLD]
      )

      const response = await post({ organizationId: 'org-1', projectId: PROJECT, modelId: NEW.id })

      expect(response.status).toBe(404)
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })

    it('404s a modelId that is not in this organization', async () => {
      const response = await post({
        organizationId: 'org-1',
        projectId: PROJECT,
        modelId: '99999999-9999-9999-9999-999999999999',
      })

      expect(response.status).toBe(404)
      expect(findDocumentInOrg).not.toHaveBeenCalled()
    })

    it('404s a model whose document a screened reader does not see', async () => {
      vi.mocked(findDocumentInOrg).mockResolvedValue(null)

      const response = await post({ organizationId: 'org-1', projectId: PROJECT, modelName: 'V3' })

      expect(response.status).toBe(404)
    })
  })
})
