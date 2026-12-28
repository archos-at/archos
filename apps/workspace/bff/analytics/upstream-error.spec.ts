// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

const captureException = vi.fn()

let tenant: unknown
vi.mock('@/lib/db/tenant-context', () => ({ getTenantContext: () => tenant }))
vi.mock('posthog-node', () => ({
  PostHog: class {
    captureException = captureException
    register = vi.fn(async () => {})
    shutdown = vi.fn(async () => {})
  },
}))

import { UpstreamError } from '@/lib/api/errors'
import { resetPosthogServerForTests } from './posthog-server'
import {
  UPSTREAM_ERROR_BURST,
  captureUpstreamError,
  resetUpstreamErrorLimiterForTests,
} from './upstream-error'

const storeDown = () =>
  new UpstreamError('Object storage is unavailable', { operation: 'ensureTenantBucket', code: 'InternalError' })

describe('captureUpstreamError', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    captureException.mockReset()
    tenant = undefined
    resetPosthogServerForTests()
    resetUpstreamErrorLimiterForTests()
  })

  test('sends nothing while PostHog is not configured', () => {
    expect(captureUpstreamError(storeDown(), 'req_1')).toBe(false)
    expect(captureException).not.toHaveBeenCalled()
  })

  test('files the exception under the acting member and office when the request had a tenant scope', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com')
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
    tenant = { kind: 'tenant', organizationId: 'org_1', userId: 'user_1' }
    const error = storeDown()

    captureUpstreamError(error, 'req_1')

    expect(captureException).toHaveBeenCalledWith(error, {
      distinctId: 'user_1',
      properties: expect.objectContaining({ organization_id: 'org_1', $groups: { organization: 'org_1' } }),
      options: {},
    })
  })

  test('sends a personless exception under the system id, carrying the store operation and code', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com')
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
    const error = storeDown()

    expect(captureUpstreamError(error, 'req_1')).toBe(true)

    expect(captureException).toHaveBeenCalledWith(error, {
      distinctId: 'system',
      properties: {
        source: 'bff-upstream-error',
        request_id: 'req_1',
        operation: 'ensureTenantBucket',
        code: 'InternalError',
        $exception_fingerprint: 'upstream|local|Object storage is unavailable|ensureTenantBucket|InternalError',
        $issue_name: '[upstream] Object storage is unavailable',
      },
      options: { process_person_profile: false },
    })
  })

  test('the same fault on staging and in production is two issues', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com')
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
    const fingerprints = ['dev', 'prod'].map((deployment) => {
      vi.stubEnv('POSTHOG_DEPLOYMENT', deployment)
      captureUpstreamError(storeDown(), 'req_1')
      return captureException.mock.lastCall?.[1].properties.$exception_fingerprint as string
    })

    expect(new Set(fingerprints).size).toBe(2)
  })

  test('an outage every client retries costs one burst per window', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com')
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    for (let i = 0; i < UPSTREAM_ERROR_BURST * 3; i += 1) captureUpstreamError(storeDown(), `req_${i}`)

    expect(captureException).toHaveBeenCalledTimes(UPSTREAM_ERROR_BURST)
  })

  test('the budget comes back once the window has passed', () => {
    vi.useFakeTimers()
    try {
      vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com')
      vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
      vi.spyOn(console, 'warn').mockImplementation(() => {})

      for (let i = 0; i <= UPSTREAM_ERROR_BURST; i += 1) captureUpstreamError(storeDown(), `req_${i}`)
      vi.advanceTimersByTime(5 * 60_000)

      expect(captureUpstreamError(storeDown(), 'req_after')).toBe(true)
      expect(captureException).toHaveBeenCalledTimes(UPSTREAM_ERROR_BURST + 1)
    } finally {
      vi.useRealTimers()
    }
  })
})
