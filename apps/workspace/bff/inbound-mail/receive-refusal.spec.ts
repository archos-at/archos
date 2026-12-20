/**
 * @vitest-environment node
 */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/limits/enforce', () => ({ enforceLimit: vi.fn(async () => undefined) }))
vi.mock('@/lib/workos/feature-flags', () => ({ enabledFlagsForOrganization: vi.fn(async () => ['inbound-mail']) }))
vi.mock('@/lib/authz/feature-flags', () => ({
  FEATURE_FLAGS: { inboundMail: 'inbound-mail' },
  isFeatureEnabled: ({ featureFlags }: { featureFlags: string[] }, flag: string) => featureFlags.includes(flag),
}))
vi.mock('@/lib/db/tenant-context', () => ({
  withPlatformAccess: vi.fn(async (_why: string, run: () => unknown) => run()),
  withTenant: vi.fn(async (_scope: unknown, run: () => unknown) => run()),
}))
vi.mock('./repository', () => ({
  completeReception: vi.fn(),
  findActiveAddressByToken: vi.fn(async () => ({ organizationId: 'org_1', projectId: 'project-1', addressId: 'addr-1' })),
  findMailIdByDeliveryKey: vi.fn(),
  forgetReceptionObject: vi.fn(),
  insertReception: vi.fn(),
  stagedBytes: vi.fn(async () => ({ address: 0, organization: 0 })),
}))
vi.mock('./staging', () => ({ eraseStagedObjects: vi.fn(async () => []), putRawMessage: vi.fn() }))

import { captureServer } from '@/lib/analytics/posthog-server'
import { FilesRefusal } from '@/lib/files/client'
import type { VerifiedSignature } from '@/lib/internal-auth'
import { enabledFlagsForOrganization } from '@/lib/workos/feature-flags'
import { describeError, receiveInboundMail } from './receive'
import { ENVELOPE_FROM_HEADER, ENVELOPE_TO_HEADER } from './contract'
import { eraseStagedObjects, putRawMessage } from './staging'

const BODY = 'x'.repeat(10)
const signature = {
  keyId: 'worker-1',
  contentLength: 10,
  contentDigest: `sha-256=:${createHash('sha256').update(BODY).digest('base64')}:`,
} as unknown as VerifiedSignature

function delivery(): Request {
  return new Request('https://app.example.org/api/internal/signed/inbound-mail', {
    method: 'POST',
    headers: {
      [ENVELOPE_TO_HEADER]: 'project+haus.abcdefghijkl@inbox.example.org',
      [ENVELOPE_FROM_HEADER]: 'a@example.com',
    },
    body: BODY,
  })
}

function refusal(): Record<string, unknown> {
  const call = vi.mocked(captureServer).mock.calls.find(([event]) => event.event === 'inbound_mail_refused')
  return (call?.[0].properties ?? {}) as Record<string, unknown>
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INBOUND_MAIL_DOMAIN', 'inbox.example.org')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('a refused delivery', () => {
  it('names the body step and the file service’s refusal behind the 503, and takes the reception’s file back', async () => {
    vi.mocked(putRawMessage).mockRejectedValue(
      new FilesRefusal('upload', 503, { error: 'unavailable', message: 'the store behind home project.project-1 is away' })
    )

    const response = await receiveInboundMail({ request: delivery(), signature })

    expect(response.status).toBe(503)
    expect(refusal()).toEqual({
      reason: 'unavailable',
      stage: 'body',
      error: 'InboundMailRetryError:SERVICE_UNAVAILABLE < FilesRefusal',
    })
    const line = vi.mocked(console.error).mock.calls.flat().join(' ')
    expect(line).toContain('stage=body')
    expect(line).not.toContain('project.project-1')
    const [staged] = vi.mocked(putRawMessage).mock.calls[0]
    expect(staged).toMatchObject({ organizationId: 'org_1', projectId: 'project-1' })
    expect(eraseStagedObjects).toHaveBeenCalledWith('org_1', [staged.fileId])
  })

  it('names the feature step when the office’s settings cannot be read', async () => {
    vi.mocked(enabledFlagsForOrganization).mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'ECONNRESET' }))

    await receiveInboundMail({ request: delivery(), signature })

    expect(refusal()).toMatchObject({ reason: 'unavailable', stage: 'feature', error: 'InboundMailRetryError:SERVICE_UNAVAILABLE < Error:ECONNRESET' })
  })
})

describe('describeError', () => {
  it('follows causes and keeps an object store’s code and status, never a message', () => {
    const s3 = Object.assign(new Error('Access Denied for org secret'), {
      name: 'AccessDenied',
      Code: 'AccessDenied',
      $metadata: { httpStatusCode: 403 },
    })
    const outer = new Error('outer', { cause: s3 })
    expect(describeError(outer)).toBe('Error < AccessDenied:AccessDenied:http403')
    expect(describeError(outer)).not.toContain('secret')
  })

  it('stops at four causes', () => {
    let error: Error = new Error('0')
    for (let i = 0; i < 6; i += 1) error = new Error(String(i), { cause: error })
    expect(describeError(error).split(' < ')).toHaveLength(4)
  })
})
