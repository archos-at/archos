/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/llm-credentials/service', () => ({ resolveActiveCredentialForBackend: vi.fn() }))
vi.mock('@/lib/llm-credentials/office-key', () => ({ resolveOfficeKey: vi.fn() }))

import { ServiceUnavailableError } from '@/lib/api/errors'
import { resolveOfficeKey } from '@/lib/llm-credentials/office-key'
import { resolveActiveCredentialForBackend } from '@/lib/llm-credentials/service'
import { GET } from './route'

const asked = () =>
  GET(
    new Request('http://frontend/api/internal/llm-credential?organizationId=org_1', {
      headers: { 'X-Internal-Token': 'internal' },
    }) as never,
    undefined as never,
  )

const OFFICE_KEY = { apiKey: 'sk-office', keyFingerprint: 'fp' } // pragma: allowlist secret

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', 'internal')
  vi.mocked(resolveActiveCredentialForBackend).mockReset().mockResolvedValue(null)
  vi.mocked(resolveOfficeKey).mockReset().mockResolvedValue(OFFICE_KEY)
})

describe('GET /api/internal/llm-credential', () => {
  it('serves the key held for the office beside its own, and is never cached', async () => {
    const response = await asked()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ credential: null, platformKey: OFFICE_KEY, platformKeyUnavailable: false })
  })

  it.each([resolveOfficeKey, resolveActiveCredentialForBackend])('fails rather than answer a missing key as none', async (lookup) => {
    vi.mocked(lookup).mockRejectedValue(new ServiceUnavailableError('no key'))
    expect((await asked()).status).toBe(503)
  })

  it('keeps serving the own key of an office when the key we hold for it cannot be had, and says so', async () => {
    const own = { id: 'cred', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-own', keyFingerprint: 'fp' } // pragma: allowlist secret
    vi.mocked(resolveActiveCredentialForBackend).mockResolvedValue(own as never)
    vi.mocked(resolveOfficeKey).mockRejectedValue(new ServiceUnavailableError('no key'))
    expect(await (await asked()).json()).toEqual({ credential: own, platformKey: null, platformKeyUnavailable: true })
  })
})
