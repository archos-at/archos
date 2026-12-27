// @disk-inputs: bff/document-design/__fixtures__/**, bff/document-design/__fixtures__/default/**
/**
 * @vitest-environment node
 */

import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/document-design/platform-default', () => ({
  PLATFORM_DEFAULT_DIR: join(process.cwd(), 'bff', 'document-design', '__fixtures__', 'default'),
}))
vi.mock('@/lib/document-design/repository', () => ({
  findScopedDesignSystemRow: vi.fn(async () => null),
  findDesignSystemRow: vi.fn(async () => null),
  listDesignSystemFiles: vi.fn(async () => new Map()),
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn() }))
vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { withTenant } from '@/lib/db/tenant-context'
import { findOrganization } from '@/lib/organizations/repository'
import type { Organization } from '@/lib/db/schema/organizations'
import { buildRequestContextEnvelope, REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'
import { GET } from './route'

const SECRET = 'internal-token-for-tests' // pragma: allowlist secret
const CONVERSATION = '0b9c1f7e-6a2d-4c55-9f0e-2d7c8a1b3e4f'
const FIXTURE_REVISION = '3f2a9c0d1e2b3a4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4'

type Served = { name: string; scope: string; revision: string; files: { path: string; base64: string }[] }

function envelopeHeaders(conversationId: string | null = CONVERSATION, secret = SECRET) {
  const { header, signature } = buildRequestContextEnvelope(
    { organizationId: 'org_1', userId: 'user_1', projectId: null, conversationId, collectionScope: [], issuedAt: Date.now() },
    secret,
  )
  return { [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header, [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '' }
}

function request(conversationId: string, headers: Record<string, string> = envelopeHeaders()) {
  return new Request(`https://example.test/api/internal/design-system?conversation_id=${conversationId}`, {
    headers: { 'x-internal-token': SECRET, ...headers },
  })
}

function organization(homeCountry: string | null): Organization {
  return { workosOrganizationId: 'org_1', homeCountry } as Organization
}

function text(served: Served, path: string): string {
  const file = served.files.find((entry) => entry.path === path)
  if (!file) throw new Error(`${path} was not served`)
  return Buffer.from(file.base64, 'base64').toString('utf8')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(findOrganization).mockResolvedValue(organization('CH'))
})

describe('GET /api/internal/design-system', () => {
  it('serves the platform default with the office’s locale in the manifest, and only the faces it may embed', async () => {
    const response = await GET(request(CONVERSATION))
    const served = (await response.json()) as Served

    expect(response.status).toBe(200)
    expect(served).toMatchObject({ name: 'fixture default', scope: 'platform' })
    expect(served.files.map((file) => file.path)).toEqual([
      'README.md',
      'build/typst.typ',
      'design.json',
      'fonts/Fixture-Regular.ttf',
      'manifest.json',
    ])
    expect(JSON.parse(text(served, 'manifest.json'))).toMatchObject({ revision: FIXTURE_REVISION, locale: 'de-CH' })
    expect(text(served, 'build/typst.typ')).toContain('#let accent')
    expect(response.headers.get('ETag')).toBe(`"${served.revision}"`)
    expect(vi.mocked(withTenant)).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'user_1' }, expect.any(Function))
  })

  it('gives each locale its own revision, so a cache by revision never serves one office’s locale to another', async () => {
    const swiss = (await (await GET(request(CONVERSATION))).json()) as Served
    vi.mocked(findOrganization).mockResolvedValue(organization(null))
    const unplaced = (await (await GET(request(CONVERSATION))).json()) as Served

    expect(JSON.parse(text(unplaced, 'manifest.json')).locale).toBe('de-AT')
    expect(unplaced.revision).not.toBe(swiss.revision)
    expect(unplaced.revision).toMatch(/^[0-9a-f]{64}$/)
  })

  it('answers 304 without the files when the caller holds the revision', async () => {
    const etag = (await GET(request(CONVERSATION))).headers.get('ETag') ?? ''
    const response = await GET(request(CONVERSATION, { ...envelopeHeaders(), 'If-None-Match': etag }))

    expect(response.status).toBe(304)
    expect(await response.text()).toBe('')
  })

  it('refuses the token alone, an envelope signed with another secret, and another conversation', async () => {
    expect((await GET(request(CONVERSATION, {}))).status).toBe(401)
    expect((await GET(request(CONVERSATION, envelopeHeaders(CONVERSATION, 'other-secret')))).status).toBe(401)
    expect((await GET(request(CONVERSATION, envelopeHeaders('another-conversation')))).status).toBe(400)
    expect((await GET(request(CONVERSATION, envelopeHeaders(null)))).status).toBe(400)
    expect(vi.mocked(findOrganization)).not.toHaveBeenCalled()
  })
})
