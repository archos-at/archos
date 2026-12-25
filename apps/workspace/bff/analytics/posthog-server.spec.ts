// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

const capture = vi.fn()
const register = vi.fn(async (_properties: Record<string, unknown>) => {})
const constructed: Array<{ token: string; options: Record<string, unknown> }> = []

vi.mock('posthog-node', () => ({
  PostHog: class {
    capture = capture
    register = register
    shutdown = vi.fn(async () => {})
    constructor(token: string, options: Record<string, unknown>) {
      constructed.push({ token, options })
    }
  },
}))

import { captureServer, createPosthogBatch, getPosthogServer, resetPosthogServerForTests } from './posthog-server'
import { scrubServerEvent } from './scrub-server-event'

const enable = (): void => {
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com/')
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
}

describe('captureServer', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    capture.mockReset()
    register.mockClear()
    constructed.length = 0
    resetPosthogServerForTests()
  })

  test('is a no-op while PostHog is not configured: no client, nothing queued', () => {
    expect(captureServer({ event: 'user_signed_in', distinctId: 'user_1' })).toBe(false)

    expect(getPosthogServer()).toBeNull()
    expect(constructed).toHaveLength(0)
    expect(capture).not.toHaveBeenCalled()
  })

  test('is a no-op with only one of the two settings', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com')

    expect(captureServer({ event: 'user_signed_in', distinctId: 'user_1' })).toBe(false)
    expect(constructed).toHaveLength(0)
  })

  test('queues the event under the acting user with the organization as a property and as the organization group', () => {
    enable()

    const queued = captureServer({
      event: 'resource_shared',
      distinctId: 'user_1',
      organizationId: 'org_1',
      properties: { resource_type: 'document', role: 'collaborator' },
    })

    expect(queued).toBe(true)
    expect(capture).toHaveBeenCalledTimes(1)
    const sent = capture.mock.calls[0]?.[0] as Record<string, unknown>
    expect(sent).toEqual({
      event: 'resource_shared',
      distinctId: 'user_1',
      properties: {
        resource_type: 'document',
        role: 'collaborator',
        organization_id: 'org_1',
        $groups: { organization: 'org_1' },
      },
      options: {},
    })
  })

  test('a system action in an office gets a stable per-office id, personless, in the office group', () => {
    enable()

    captureServer({ event: 'job_run_started', distinctId: null, organizationId: 'org_1', properties: { job_id: 'j1' } })

    expect(capture).toHaveBeenCalledWith({
      event: 'job_run_started',
      distinctId: 'organization:org_1',
      properties: {
        job_id: 'j1',
        organization_id: 'org_1',
        $groups: { organization: 'org_1' },
      },
      options: { process_person_profile: false },
    })
  })

  test('an exported event keeps its own id and time, so a second send is recognised', () => {
    enable()
    const event = { uuid: '0b4c3f0e-0f6b-5a57-9d3a-6a4f3a1f2b10', timestamp: new Date('2026-10-20T06:00:00Z') }

    createPosthogBatch()?.capture({ event: 'llm_usage_hourly', distinctId: null, organizationId: 'org_1', ...event })

    expect(capture).toHaveBeenCalledWith(expect.objectContaining(event))
  })

  test('an event with neither user nor office shares one system id instead of a fresh UUID', () => {
    enable()

    captureServer({ event: 'job_run_started', distinctId: null })

    expect(capture).toHaveBeenCalledWith({
      event: 'job_run_started',
      distinctId: 'system',
      properties: {},
      options: { process_person_profile: false },
    })
  })

  test('an id that stands for something, not someone, makes no person', () => {
    enable()

    captureServer({ event: 'cad_installer_finished', distinctId: '0b5c3f0e-8d1a-4f6e-9c2b-7a4d1e6f3b20', personless: true })

    expect(capture).toHaveBeenCalledWith({
      event: 'cad_installer_finished',
      distinctId: '0b5c3f0e-8d1a-4f6e-9c2b-7a4d1e6f3b20',
      properties: {},
      options: { process_person_profile: false },
    })
  })

  test('every event carries the deployed commit and the service as super properties', () => {
    enable()
    vi.stubEnv('GIT_SHA', 'abc1234')
    vi.stubEnv('OTEL_SERVICE_NAME', 'grid-scheduler')
    vi.stubEnv('WORKOS_REDIRECT_URI', '')
    vi.stubEnv('NEXT_PUBLIC_WORKOS_REDIRECT_URI', '')
    vi.stubEnv('POSTHOG_DEPLOYMENT', '')

    getPosthogServer()
    getPosthogServer()

    expect(register).toHaveBeenCalledTimes(1)
    expect(register).toHaveBeenCalledWith({ release: 'abc1234', service: 'grid-scheduler' })
  })

  test('names the deployment by its app host, so staging and production stay apart', () => {
    enable()
    vi.stubEnv('GIT_SHA', 'abc1234')
    vi.stubEnv('OTEL_SERVICE_NAME', 'grid-ui')
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.dev.example.test/api/auth/callback')

    getPosthogServer()

    expect(register).toHaveBeenCalledWith({ release: 'abc1234', service: 'grid-ui', app_host: 'app.dev.example.test' })
  })

  test('a blank service name falls back, and app_host comes from the MCP resource URL when the redirect URI is unset', () => {
    enable()
    vi.stubEnv('GIT_SHA', 'abc1234')
    vi.stubEnv('OTEL_SERVICE_NAME', '  ')
    vi.stubEnv('WORKOS_REDIRECT_URI', '')
    vi.stubEnv('NEXT_PUBLIC_WORKOS_REDIRECT_URI', '')
    vi.stubEnv('MCP_RESOURCE_URL', 'https://app.example.test/api/mcp')

    getPosthogServer()

    expect(register).toHaveBeenCalledWith(expect.objectContaining({ app_host: 'app.example.test' }))
  })

  test('never throws when the client does', () => {
    enable()
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    capture.mockImplementation(() => {
      throw new Error('queue full')
    })

    expect(captureServer({ event: 'user_signed_in', distinctId: 'user_1' })).toBe(false)
  })

  test('the client is built once, with GeoIP off and the URL scrubber as its last hook', () => {
    enable()

    captureServer({ event: 'user_signed_in', distinctId: 'a' })
    captureServer({ event: 'user_signed_in', distinctId: 'b' })

    expect(constructed).toHaveLength(1)
    expect(constructed[0]?.token).toBe('phc_test')
    expect(constructed[0]?.options).toMatchObject({
      host: 'https://eu.i.posthog.com',
      disableGeoip: true,
    })
    expect(constructed[0]?.options.beforeSend).toBe(scrubServerEvent)
  })

  test('the hook the client is given strips a signed URL and an OAuth grant from an event', () => {
    enable()
    getPosthogServer()
    const beforeSend = constructed[0]?.options.beforeSend as typeof scrubServerEvent

    const sent = beforeSend({
      event: 'user_signed_in',
      properties: {
        callback: '/api/auth/callback?code=abc&state=def',
        image: 'https://x.example/i/1?sig=ff&w=2',
      },
    })

    expect(sent?.properties).toEqual({
      callback: '/api/auth/callback',
      image: 'https://x.example/i/1?w=2',
    })
  })
})
