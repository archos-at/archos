import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { CapturedNetworkRequest } from 'posthog-js'
import { connectServerHref } from '@/shared/navigation/connect-server-href'
import { SERVICE_HEADERS } from '../proxy/ws-upgrade-headers.js'
import {
  DISABLED_POSTHOG_CONFIG,
  adoptServerIdentity,
  buildPosthogInitOptions,
  buildSessionRecordingOptions,
  capturePosthog,
  getPosthogSupportContext,
  identifyPosthog,
  initPosthogClient,
  isPosthogEnabled,
  isPosthogOptedOut,
  maskReplayNetworkRequest,
  optInPosthog,
  optOutPosthog,
  registerPosthogContext,
  resetPosthog,
  scrubEvent,
  SERVICE_HEADER_NAMES,
  stripUrlQuery,
  type PostHogConfig,
} from './posthog'
import {
  DEFAULT_REPLAY_SAMPLE_RATE,
  REPLAY_BLOCK_CLASS,
  parseReplaySampleRate,
  postHogConfigFromEnv,
  posthogAssetHost,
  posthogUiHost,
} from './posthog-config'

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  register: vi.fn(),
  unregister: vi.fn(),
  setPersonProperties: vi.fn(),
  group: vi.fn(),
  resetGroups: vi.fn(),
  reset: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
  has_opted_out_capturing: vi.fn(() => false),
  get_session_id: vi.fn((): unknown => '0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70'),
}))

vi.mock('posthog-js', () => ({ default: sdk }))

describe('posthog analytics facade', () => {
  test('stays disabled when initialized without configuration', () => {
    initPosthogClient(DISABLED_POSTHOG_CONFIG)
    expect(isPosthogEnabled()).toBe(false)
  })

  test('capture/identify/reset are silent no-ops while disabled', async () => {
    expect(() => {
      capturePosthog('project_created')
      capturePosthog('skill_enabled_changed', { scope: 'curated', enabled: true })
      identifyPosthog('user-1')
      registerPosthogContext({ organizationId: 'org_1', role: 'admin' })
      optOutPosthog()
      optInPosthog()
      resetPosthog()
    }).not.toThrow()
    expect(isPosthogOptedOut()).toBe(false)
    expect(getPosthogSupportContext()).toEqual({ sessionId: null })
    expect(isPosthogEnabled()).toBe(false)
  })
})

describe('posthog browser configuration from the environment', () => {
  test('replay is on unless the deployment switches it off', () => {
    expect(postHogConfigFromEnv({}).sessionReplay).toBe(true)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_SESSION_REPLAY: 'true' }).sessionReplay).toBe(true)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_SESSION_REPLAY: 'false' }).sessionReplay).toBe(false)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_SESSION_REPLAY: ' 0 ' }).sessionReplay).toBe(false)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_SESSION_REPLAY: 'nonsense' }).sessionReplay).toBe(true)
  })

  test('the first-party proxy is on unless the deployment switches it off', () => {
    expect(postHogConfigFromEnv({}).proxy).toBe(true)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_PROXY: 'false' }).proxy).toBe(false)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_PROXY: '0' }).proxy).toBe(false)
    expect(postHogConfigFromEnv({ NEXT_PUBLIC_POSTHOG_PROXY: 'true' }).proxy).toBe(true)
  })

  test('every session is recorded unless the sample rate says otherwise, and nonsense is rejected', () => {
    expect(DEFAULT_REPLAY_SAMPLE_RATE).toBe(1)
    expect(parseReplaySampleRate(undefined)).toBe(1)
    expect(parseReplaySampleRate('')).toBe(1)
    expect(parseReplaySampleRate('abc')).toBe(1)
    expect(parseReplaySampleRate('1.5')).toBe(1)
    expect(parseReplaySampleRate('-0.1')).toBe(1)
    expect(parseReplaySampleRate('0.05')).toBe(0.05)
    expect(parseReplaySampleRate('0')).toBe(0)
    expect(parseReplaySampleRate('1')).toBe(1)
  })

  test('derives the app host and the asset host from a PostHog Cloud ingestion host', () => {
    expect(posthogUiHost('https://eu.i.posthog.com')).toBe('https://eu.posthog.com')
    expect(posthogUiHost('https://us.i.posthog.com/')).toBe('https://us.posthog.com')
    expect(posthogUiHost('https://ph.corp.example')).toBe('https://ph.corp.example')
    expect(posthogAssetHost('https://eu.i.posthog.com')).toBe('https://eu-assets.i.posthog.com')
    expect(posthogAssetHost('https://ph.corp.example/')).toBe('https://ph.corp.example')
  })
})

describe('session replay privacy options', () => {
  const recording = buildSessionRecordingOptions(0.2)

  test('masks every input and every text node', () => {
    expect(recording.maskAllInputs).toBe(true)
    expect(recording.maskTextSelector).toBe('*')
  })

  test('blocks media and the document viewers, and records no canvas', () => {
    expect(recording.blockClass).toBe(REPLAY_BLOCK_CLASS)
    for (const tag of ['img', 'video', 'canvas', 'iframe']) {
      expect(recording.blockSelector).toContain(tag)
    }
    expect(recording.captureCanvas).toEqual({ recordCanvas: false })
  })

  test('blocks anything carrying a signed capability URL, plain or as next/image encodes it', () => {
    const selector = recording.blockSelector ?? ''
    for (const attribute of ['src', 'srcset', 'href']) {
      expect(selector).toContain(`[${attribute}*="sig=" i]`)
      expect(selector).toContain(`[${attribute}*="sig%3D" i]`)
    }
  })

  test('strips the query string and fragment from a recorded URL', () => {
    expect(stripUrlQuery('/api/images/abc?exp=1&sig=deadbeef')).toBe('/api/images/abc')
    expect(stripUrlQuery('https://app.example/x?sig=1#frag')).toBe('https://app.example/x')
    expect(stripUrlQuery('/plain')).toBe('/plain')
  })

  const request = (overrides: Partial<CapturedNetworkRequest>): CapturedNetworkRequest =>
    ({
      name: '/api/projects',
      entryType: 'resource',
      duration: 12,
      startTime: 5,
      method: 'POST',
      status: 200,
      requestHeaders: { 'content-type': 'application/json' },
      requestBody: '{"q":"Absturzhoehe"}',
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: '{"answer":"..."}',
      ...overrides,
    }) as CapturedNetworkRequest

  test('leaves out what an office named itself, in the address of a page and in a link on it', () => {
    const address = 'https://app.example/app/projects/p1/files/decisions/Umbau%20(Familie%20Huber)/12'
    expect(maskReplayNetworkRequest(request({ name: address })).name).toBe('https://app.example/app/projects/p1/files/decisions')
    expect(buildSessionRecordingOptions(1).maskAttributeFn?.('href', address)).toBe('https://app.example/app/projects/p1/files/decisions')
    expect(buildSessionRecordingOptions(1).maskAttributeFn?.('class', 'flex')).toBe('flex')
  })

  test('a recorded attribute loses the code of a link', () => {
    const href = connectServerHref('https://app.example', '7K3QD-M9XTB-4RWHZ-P2VCE')
    for (const attribute of ['href', 'action', 'value']) {
      expect(buildSessionRecordingOptions(1).maskAttributeFn?.(attribute, href)).toBe('https://app.example/connect-server')
    }
  })

  test('keeps timing, drops the query and the bodies of a successful request', () => {
    const masked = maskReplayNetworkRequest(request({ name: '/api/images/abc?sig=deadbeef', method: 'GET' }))

    expect(masked.name).toBe('/api/images/abc')
    expect(masked).toMatchObject({ method: 'GET', status: 200, duration: 12 })
    expect(masked.requestBody).toBeUndefined()
    expect(masked.responseBody).toBeUndefined()
    expect(masked.requestHeaders).toEqual({ 'content-type': 'application/json' })
  })

  test('strips credentials and x-grid-* from recorded headers, in any case', () => {
    const masked = maskReplayNetworkRequest(
      request({
        requestHeaders: {
          Authorization: 'Bearer SECRET',
          cookie: 'wos-session=SECRET',
          'X-Grid-Internal-Token': 'SECRET',
          'x-grid-org': 'org_1',
          accept: 'application/json',
        },
        responseHeaders: { 'Set-Cookie': 'a=SECRET', 'content-type': 'application/json' },
      })
    )

    expect(masked.requestHeaders).toEqual({ accept: 'application/json' })
    expect(masked.responseHeaders).toEqual({ 'content-type': 'application/json' })
  })

  test('strips every service header under the name the backend reads it by', () => {
    const masked = maskReplayNetworkRequest(
      request({
        requestHeaders: {
          ...Object.fromEntries(SERVICE_HEADER_NAMES.map((name) => [name, 'SECRET'])),
          accept: 'application/json',
        },
      })
    )

    expect(masked.requestHeaders).toEqual({ accept: 'application/json' })
  })

  test('redacts the same service headers the WebSocket proxy strips from a client', () => {
    expect(new Set(SERVICE_HEADER_NAMES)).toEqual(new Set(SERVICE_HEADERS))
  })

  test('keeps the bodies of a failed request, which is what explains it', () => {
    const masked = maskReplayNetworkRequest(request({ status: 422, responseBody: '{"error":"invalid"}' }))
    expect(masked.requestBody).toBe('{"q":"Absturzhoehe"}')
    expect(masked.responseBody).toBe('{"error":"invalid"}')
  })

  test.each([
    '/api/organization/llm-credentials',
    '/api/organization/llm-credentials/openrouter',
    '/api/internal/skills/resolve',
    '/api/auth/callback',
    '/api/organization/audit-portal',
    '/api/platform/audit-portal',
  ])('never keeps a body for %s, even when it failed', (name) => {
    const masked = maskReplayNetworkRequest(
      request({
        name: `${name}?x=1`,
        status: 500,
        requestBody: '{"apiKey":"sk-SECRET"}',
        responseBody: '{"link":"https://x"}',
      })
    )
    expect(masked.requestBody).toBeUndefined()
    expect(masked.responseBody).toBeUndefined()
  })

  test('is wired to the recorder through the init options', () => {
    expect(recording.maskCapturedNetworkRequestFn).toBe(maskReplayNetworkRequest)
  })
})

const enabledConfig: PostHogConfig = {
  host: 'https://eu.i.posthog.com',
  projectToken: 'phc_test',
  sessionReplay: false,
  replaySampleRate: 0.2,
  proxy: false,
}

const identity = {
  distinctId: 'user_01',
  organizationId: 'org_01',
  organizationName: 'Planungsbüro Muster',
  role: 'admin',
  locale: 'de',
}

describe('posthog init options', () => {
  test('sends the tracing headers to the app itself and to nobody else', () => {
    expect(buildPosthogInitOptions(enabledConfig, identity, 'app.example').tracing_headers).toEqual(['app.example'])
    expect('tracing_headers' in buildPosthogInitOptions(enabledConfig, identity)).toBe(false)
  })

  test('the SDK masks the secret query keys in the URLs it owns', () => {
    const options = buildPosthogInitOptions(enabledConfig)
    expect(options.mask_personal_data_properties).toBe(true)
    expect(options.custom_personal_data_properties).toEqual(['sig', 'token', 'secret', 'key', 'code', 'state'])
  })

  test('the SDK never records the part of an address that no server is sent', () => {
    expect(buildPosthogInitOptions(enabledConfig).disable_capture_url_hashes).toBe(true)
  })

  test('autocapture keeps element text and attributes; the secrets are handled by exception', () => {
    const options = buildPosthogInitOptions(enabledConfig)
    expect(options.mask_all_text).toBe(false)
    expect(options.mask_all_element_attributes).toBe(false)
    expect(options.before_send).toBe(scrubEvent)
  })

  test('disables recording only when the deployment switches replay off', () => {
    expect(buildPosthogInitOptions(enabledConfig).disable_session_recording).toBe(true)
    expect(buildPosthogInitOptions({ ...enabledConfig, sessionReplay: true }).disable_session_recording).toBe(false)
  })

  test('talks to PostHog directly without the proxy, and to /ingest with it', () => {
    const direct = buildPosthogInitOptions(enabledConfig)
    expect(direct.api_host).toBe('https://eu.i.posthog.com')
    expect('ui_host' in direct).toBe(false)

    const proxied = buildPosthogInitOptions({ ...enabledConfig, proxy: true })
    expect(proxied.api_host).toBe('/ingest')
    expect(proxied.ui_host).toBe('https://eu.posthog.com')
  })
})

describe('adoptServerIdentity', () => {
  const client = (current: string) => ({
    get_distinct_id: vi.fn(() => current),
    reset: vi.fn(),
    identify: vi.fn(),
  })

  test('does nothing when the SDK already holds the signed-in person', () => {
    const sdkClient = client('user_01')
    adoptServerIdentity(sdkClient, 'user_01')
    expect(sdkClient.reset).not.toHaveBeenCalled()
    expect(sdkClient.identify).not.toHaveBeenCalled()
  })

  test('resets before identifying when the browser still holds another person', () => {
    const sdkClient = client('user_00')
    adoptServerIdentity(sdkClient, 'user_01')
    expect(sdkClient.reset).toHaveBeenCalledTimes(1)
    expect(sdkClient.identify).toHaveBeenCalledWith('user_01')
    expect(sdkClient.reset.mock.invocationCallOrder[0]).toBeLessThan(sdkClient.identify.mock.invocationCallOrder[0]!)
  })

  test('registers the release at init, after the identity was adopted, and reads it from GIT_SHA', () => {
    const loaded = buildPosthogInitOptions({ ...enabledConfig, release: 'abc1234' }, identity).loaded as (
      client: unknown
    ) => void
    const sdkClient = { get_distinct_id: () => 'user_00', reset: vi.fn(), identify: vi.fn(), register: vi.fn() }
    loaded(sdkClient)
    expect(sdkClient.register).toHaveBeenCalledWith({ release: 'abc1234' })
    expect(sdkClient.reset.mock.invocationCallOrder[0]).toBeLessThan(sdkClient.register.mock.invocationCallOrder[0]!)
    expect(postHogConfigFromEnv({ GIT_SHA: 'abc1234' }).release).toBe('abc1234')
    expect(postHogConfigFromEnv({ GIT_SHA: 'unknown' }).release).toBe('')
  })
})

describe('scrubEvent (before_send)', () => {
  const capture = (properties: Record<string, unknown>, event = '$pageview') =>
    ({ uuid: 'u', event, properties }) as Parameters<typeof scrubEvent>[0]

  test('an event whose URL carries ?code=x&state=y loses both', () => {
    const scrubbed = scrubEvent(
      capture({
        $current_url: 'https://app.example/api/auth/callback?code=x&state=y',
        $pathname: '/api/auth/callback',
        $referrer: 'https://idp.example/authorize?state=y&client=example',
      })
    )
    expect(scrubbed?.properties).toEqual({
      $current_url: 'https://app.example/api/auth/callback',
      $pathname: '/api/auth/callback',
      $referrer: 'https://idp.example/authorize?client=example',
    })
  })

  test('an event in a chat carries no page title, because the tab names what the person asked', () => {
    const titles = { $title: 'Fluchtweg im Hof · Chat', title: 'Fluchtweg im Hof · Chat' }
    for (const $pathname of ['/app/projects/p1/chat', '/app/personal/chat', '/app/chat']) {
      expect(scrubEvent(capture({ ...titles, $pathname }))?.properties).toEqual({ $pathname })
    }
    expect(scrubEvent(capture({ ...titles, $pathname: '/app/projects' }))?.properties).toMatchObject(titles)
  })

  test('the code of a link is in no key and no value of an event', () => {
    const href = connectServerHref('https://app.example', '7K3QD-M9XTB-4RWHZ-P2VCE')
    const scrubbed = scrubEvent({
      ...capture({ $heatmap_data: { [href]: [{ x: 1, y: 2 }] }, $current_url: href, $prev_pageview_url: href, nested: [{ [href]: { [href]: href } }] }, '$$heatmap'),
      $set: { [href]: href },
      $set_once: { $initial_current_url: href },
    } as NonNullable<Parameters<typeof scrubEvent>[0]>)
    expect(JSON.stringify(scrubbed)).not.toMatch(/7K3QD|code/)
    expect(scrubbed?.properties.$heatmap_data).toEqual({ 'https://app.example/connect-server': [{ x: 1, y: 2 }] })
  })

  test('drops an unhandled rejection that is only a redirect() (Error: NEXT_REDIRECT)', () => {
    expect(scrubEvent(capture({ $exception_list: [{ type: 'Error', value: 'NEXT_REDIRECT' }] }, '$exception'))).toBeNull()
    expect(scrubEvent(capture({ $exception_list: [{ type: 'Error', value: 'boom' }] }, '$exception'))).not.toBeNull()
  })

  test('drops a cross-origin "Script error." without a stack (KAN-101)', () => {
    expect(scrubEvent(capture({ $exception_list: [{ type: 'Error', value: 'Script error.' }] }, '$exception'))).toBeNull()
  })

  test('scrubs a click on a signed link, element chains and exception stacks', () => {
    const scrubbed = scrubEvent(
      capture(
        {
          $external_click_url: 'https://cdn.example/f.pdf?sig=abc',
          $elements: [{ tag_name: 'a', attr__href: '/api/documents/d/image?exp=1&sig=abc' }],
          $exception_list: [{ stacktrace: { frames: [{ filename: 'https://app.example/a.js?token=t' }] } }],
        },
        '$exception'
      )
    )
    expect(JSON.stringify(scrubbed)).not.toMatch(/sig=|token=|abc/)
  })

  test('scrubs person properties set with the event and passes a null through', () => {
    const scrubbed = scrubEvent({
      ...capture({}),
      $set_once: { $initial_current_url: 'https://app.example/cb?code=c' },
    } as NonNullable<Parameters<typeof scrubEvent>[0]>)
    expect(scrubbed?.$set_once).toEqual({ $initial_current_url: 'https://app.example/cb' })
    expect(scrubEvent(null as unknown as Parameters<typeof scrubEvent>[0])).toBeNull()
  })

  test('leaves a replay chunk payload alone but still scrubs its envelope', () => {
    const payload = [{ type: 3, data: { href: '/a?code=1' } }]
    const scrubbed = scrubEvent(capture({ $snapshot_data: payload, $current_url: '/a?code=1' }, '$snapshot'))
    expect(scrubbed?.properties.$snapshot_data).toBe(payload)
    expect(scrubbed?.properties.$current_url).toBe('/a')
  })
})

describe('posthog enabled path', () => {
  const load = async (): Promise<typeof import('./posthog')> => {
    vi.resetModules()
    const mod = await import('./posthog')
    mod.initPosthogClient(enabledConfig)
    return mod
  }

  beforeEach(() => {
    vi.clearAllMocks()
    sdk.get_session_id.mockReturnValue('0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70')
  })

  afterEach(() => {
    vi.resetModules()
  })

  test('initializes once with the token and the privacy options', async () => {
    const mod = await load()
    mod.initPosthogClient(enabledConfig)

    expect(sdk.init).toHaveBeenCalledTimes(1)
    const [token, options] = sdk.init.mock.calls[0]!
    expect(token).toBe('phc_test')
    expect(options).toMatchObject({
      api_host: 'https://eu.i.posthog.com',
      persistence: 'localStorage+cookie',
      person_profiles: 'identified_only',
      disable_session_recording: true,
    })
    expect(mod.isPosthogEnabled()).toBe(true)
  })

  test.each(['', '/'])('does not start at all on the page of a link, which is for somebody without an account, with "%s" at its end', async (end) => {
    window.history.replaceState(null, '', connectServerHref('', '7K3QD-M9XTB-4RWHZ-P2VCE').replace('#', `${end}#`))
    try {
      const mod = await load()
      mod.capturePosthog('project_created')
      mod.identifyPosthog('user_01')
      expect(mod.isPosthogEnabled()).toBe(false)
      for (const [name, call] of Object.entries(sdk)) expect(call, name).not.toHaveBeenCalled()
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  test('context is registered as non-personal super properties and the office joins the organization group', async () => {
    const mod = await load()
    mod.registerPosthogContext({
      organizationId: 'org_01',
      organizationName: 'Planungsbüro Muster',
      role: 'admin',
      locale: 'de',
    })
    expect(sdk.register).toHaveBeenCalledWith({
      organization_id: 'org_01',
      organization_name: 'Planungsbüro Muster',
      user_role: 'admin',
      locale: 'de',
    })
    expect(sdk.unregister).not.toHaveBeenCalled()
    expect(sdk.group).toHaveBeenCalledWith('organization', 'org_01', { name: 'Planungsbüro Muster' })
    expect(JSON.stringify(sdk.register.mock.calls)).not.toMatch(/email/)
  })

  test('context is also set on the person, so surveys and announcements can target it', async () => {
    const mod = await load()
    mod.registerPosthogContext({ organizationId: 'org_01', organizationName: null, role: 'admin', locale: 'de' })
    expect(sdk.setPersonProperties.mock.calls).toEqual([
      [{ organization_id: 'org_01', organization_name: null, user_role: 'admin', locale: 'de' }],
    ])
    expect(JSON.stringify(sdk.setPersonProperties.mock.calls)).not.toMatch(/email|"name"/)
  })

  test('a missing context field removes its stamp instead of keeping the previous one', async () => {
    const mod = await load()
    mod.registerPosthogContext({ organizationId: 'org_02', organizationName: null, role: undefined, locale: 'en' })
    expect(sdk.register).toHaveBeenCalledWith({ organization_id: 'org_02', locale: 'en' })
    expect(sdk.unregister).toHaveBeenCalledWith('organization_name')
    expect(sdk.unregister).toHaveBeenCalledWith('user_role')
  })

  test('reset keeps the release and the deployment on the next person’s events', async () => {
    const mod = await load()
    mod.registerBuild(sdk, { release: 'abc1234', deployment: 'prod' })
    sdk.register.mockClear()
    mod.resetPosthog()
    expect(sdk.register).toHaveBeenCalledWith({ release: 'abc1234', deployment: 'prod' })
  })

  test('support context: a throwing SDK never fails the submit', async () => {
    sdk.get_session_id.mockImplementation(() => {
      throw new Error('not ready')
    })
    const mod = await load()
    expect(mod.getPosthogSupportContext()).toEqual({ sessionId: null })
  })
})
