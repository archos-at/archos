// @disk-inputs: public/sw.js
/**
 * @vitest-environment node
 */

import { createRequire } from 'node:module'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCALE_COOKIE } from '@/i18n/config'
import { PRODUCT_NAME } from '@/lib/brand'
import { LAYOUT_STORE_KEY, THEME_COLOR } from '@/app/theme-boot'

const SW_PATH = join(process.cwd(), 'public', 'sw.js')
const sw = createRequire(import.meta.url)(SW_PATH) as {
  INBOX_TAG: string
  MESSAGE_CLOSE: string
  MESSAGE_NAVIGATE: string
  UNREACHABLE_PAGE: string
  notificationOptions: (m: ReturnType<typeof parse>) => Record<string, unknown>
  notificationsToClose: <T extends { tag: string }>(n: T[], r: unknown) => T[]
  parseMessage: (text: string | null) => { title: string; body: string; url: string; tag: string; itemId: string }
  pickWindow: (windows: unknown[], origin: string) => unknown
  register: (scope: object) => void
  safeTarget: (url: unknown, origin: string) => string
  urlBase64ToBytes: (value: string) => Uint8Array
}
const parse = sw.parseMessage
const ORIGIN = 'https://app.example.test'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the payload the server sends', () => {
  it('still shows something for a payload it cannot read (a browser demands a notification per push)', () => {
    for (const text of [null, '', 'not json', '[]', '"x"', '{"title":5}']) {
      const message = parse(text)
      expect(message.title).toBe(PRODUCT_NAME)
      expect(message.url).toBe('/app/inbox')
    }
  })
})

describe('where a tap lands', () => {
  it.each([
    ['/app/projects/p1/chat?session=c1#m1', `${ORIGIN}/app/projects/p1/chat?session=c1#m1`],
    ['https://evil.example/', `${ORIGIN}/app/inbox`],
    ['//evil.example/x', `${ORIGIN}/app/inbox`],
    ['/\\evil.example', `${ORIGIN}/app/inbox`],
    ['', `${ORIGIN}/app/inbox`],
    [undefined, `${ORIGIN}/app/inbox`],
    [42, `${ORIGIN}/app/inbox`],
  ])('%s', (url, expected) => {
    expect(sw.safeTarget(url, ORIGIN)).toBe(expected)
  })

  it('prefers a focused window of ours, then a visible one, and never another site', () => {
    const other = { url: 'https://other.example/app', focused: true }
    const hidden = { url: `${ORIGIN}/app/a`, focused: false, visibilityState: 'hidden' }
    const visible = { url: `${ORIGIN}/app/b`, focused: false, visibilityState: 'visible' }
    const focused = { url: `${ORIGIN}/app/c`, focused: true, visibilityState: 'visible' }
    expect(sw.pickWindow([other, hidden, visible, focused], ORIGIN)).toBe(focused)
    expect(sw.pickWindow([other, hidden, visible], ORIGIN)).toBe(visible)
    expect(sw.pickWindow([other, hidden], ORIGIN)).toBe(hidden)
    expect(sw.pickWindow([other], ORIGIN)).toBeNull()
    expect(sw.pickWindow([], ORIGIN)).toBeNull()
  })
})

describe('closing notifications the page says are no longer news', () => {
  const shown = [
    { tag: 'a', data: { itemId: 'i-a' } },
    { tag: 'b', data: { itemId: 'i-b' } },
    { tag: 'c' },
  ]
  it('closes the named tags or items, all of them, or none', () => {
    expect(sw.notificationsToClose(shown, { tags: ['b'] })).toEqual([shown[1]])
    expect(sw.notificationsToClose(shown, { itemIds: ['i-a', 'i-unknown'] })).toEqual([shown[0]])
    expect(sw.notificationsToClose(shown, { all: true })).toEqual(shown)
    expect(sw.notificationsToClose(shown, {})).toEqual([])
    expect(sw.notificationsToClose(shown, null)).toEqual([])
  })
})

describe('the application server key', () => {
  it('decodes URL-safe base64 to the bytes the browser wants', () => {
    expect(Array.from(sw.urlBase64ToBytes('AQID'))).toEqual([1, 2, 3])
    expect(Array.from(sw.urlBase64ToBytes('-_8'))).toEqual([251, 255])
  })
})

function boot(options: { windows?: unknown[]; fetchImpl?: (url: string, init?: Record<string, unknown>) => Promise<unknown> } = {}) {
  const listeners: Record<string, (event: Record<string, unknown>) => void> = {}
  const shown: Array<{ title: string; options: Record<string, unknown> }> = []
  const opened: string[] = []
  const notifications: Array<{ tag: string; close: ReturnType<typeof vi.fn> }> = []
  const fetchCalls: Array<{ url: string; init?: Record<string, unknown> }> = []
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => {
      listeners[type] = listener
    },
    skipWaiting: vi.fn(),
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: vi.fn(async () => options.windows ?? []),
      openWindow: vi.fn(async (url: string) => {
        opened.push(url)
      }),
    },
    registration: {
      showNotification: vi.fn(async (title: string, opts: Record<string, unknown>) => {
        shown.push({ title, options: opts })
      }),
      getNotifications: vi.fn(async () => notifications),
      pushManager: { subscribe: vi.fn() },
    },
  }
  vi.stubGlobal('fetch', async (url: string, init?: Record<string, unknown>) => {
    fetchCalls.push({ url, init })
    return options.fetchImpl ? options.fetchImpl(url, init) : { ok: false }
  })
  sw.register(scope)
  const fire = async (type: string, event: Record<string, unknown>) => {
    let pending: Promise<unknown> = Promise.resolve()
    listeners[type]?.({ ...event, waitUntil: (promise: Promise<unknown>) => (pending = promise) })
    await pending
  }
  return { listeners, scope, shown, opened, notifications, fetchCalls, fire }
}

type Listeners = ReturnType<typeof boot>['listeners']

async function open(listeners: Listeners, url: string, request: Record<string, unknown> = {}): Promise<Response | 'the browser'> {
  let answer: Promise<Response> | null = null
  listeners.fetch?.({
    request: { url, mode: 'navigate', method: 'GET', destination: 'document', ...request },
    preloadResponse: Promise.resolve(undefined),
    respondWith: (response: Promise<Response>) => (answer = response),
  })
  return answer ?? 'the browser'
}

describe('a page opened through the worker', () => {
  const offline = () => boot({ fetchImpl: async () => Promise.reject(new TypeError('Failed to fetch')) }).listeners

  it('is the server’s own answer while the server is reachable, its errors included', async () => {
    const answer = new Response('no such page', { status: 404 })
    const { listeners } = boot({ fetchImpl: async () => answer })
    expect(await open(listeners, `${ORIGIN}/app/x`)).toBe(answer)
  })

  it('is a page of ours without a connection', async () => {
    const answer = (await open(offline(), `${ORIGIN}/app`)) as Response
    expect(answer.status).toBe(503)
    expect(answer.headers.get('content-type')).toContain('text/html')
    expect(await answer.text()).toBe(sw.UNREACHABLE_PAGE)
  })

  it.each([
    ['sign-in and downloads', `${ORIGIN}/api/auth/signin`, {}],
    ['a frame', `${ORIGIN}/app`, { destination: 'iframe' }],
    ['a sent form', `${ORIGIN}/app`, { method: 'POST' }],
    ['a request of the page', `${ORIGIN}/app`, { mode: 'cors', destination: '' }],
  ])('leaves %s to the browser', async (_what, url, request) => {
    expect(await open(offline(), url, request)).toBe('the browser')
  })

  it('reads the app’s own colours, language cookie and theme', () => {
    for (const shared of [THEME_COLOR.light, THEME_COLOR.dark, `${LOCALE_COOKIE}=`, PRODUCT_NAME]) {
      expect(sw.UNREACHABLE_PAGE).toContain(shared)
    }
    expect(sw.UNREACHABLE_PAGE).toMatch(new RegExp(`getItem\\(['"]${LAYOUT_STORE_KEY}['"]\\)`))
  })
})

describe('a save sent while the page closes', () => {
  it('goes past the worker, which would lose it with the page', async () => {
    const addRoutes = vi.fn(async (_routes: { condition: { requestMethod: string }; source: string }[]) => undefined)
    const { fire, scope } = boot()
    await fire('install', { addRoutes })
    const routes = addRoutes.mock.calls.flatMap(([given]) => given)
    expect(routes.map(({ condition }) => condition.requestMethod).toSorted()).toEqual(['DELETE', 'PATCH', 'POST', 'PUT'])
    expect(new Set(routes.map(({ source }) => source))).toEqual(new Set(['network']))
    expect(scope.skipWaiting).toHaveBeenCalledOnce()
  })

  it('does not keep the worker from installing where the browser knows no routes or refuses them', async () => {
    for (const event of [{}, { addRoutes: () => Promise.reject(new TypeError('unknown condition')) }]) {
      const { fire, scope } = boot()
      await fire('install', event)
      expect(scope.skipWaiting).toHaveBeenCalledOnce()
    }
  })
})

describe('the registered worker', () => {
  it('never touches a cache, whatever it handles', async () => {
    const touched: string[] = []
    vi.stubGlobal(
      'caches',
      new Proxy(
        {},
        {
          get: (_target, name) => {
            touched.push(String(name))
            return () => undefined
          },
        }
      )
    )
    const { listeners, fire, notifications } = boot()
    notifications.push({ tag: 'a', close: vi.fn() })
    await fire('install', {})
    await fire('activate', {})
    await fire('push', { data: null })
    await fire('message', { data: { type: 'close-notifications', all: true } })
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/app/inbox', itemId: 'item-1' } } })
    await fire('pushsubscriptionchange', {})
    await open(listeners, `${ORIGIN}/app`)
    expect(Object.keys(listeners).sort()).toEqual(
      ['activate', 'fetch', 'install', 'message', 'notificationclick', 'push', 'pushsubscriptionchange'].sort()
    )
    expect(touched).toEqual([])
  })

  it('shows a generic notification for an empty push', async () => {
    const { fire, shown } = boot()
    await fire('push', { data: null })
    expect(shown).toHaveLength(1)
    expect(shown[0]?.title).toBe(PRODUCT_NAME)
  })

  it('takes an open tab to the item and focuses it', async () => {
    const client = {
      url: `${ORIGIN}/app/projects`,
      focused: false,
      visibilityState: 'visible',
      focus: vi.fn(async () => undefined),
      navigate: vi.fn(async () => ({})),
      postMessage: vi.fn(),
    }
    const { fire, opened } = boot({ windows: [client] })
    const close = vi.fn()
    await fire('notificationclick', { notification: { close, data: { url: '/app/projects/p1/chat?session=c1' } } })
    expect(close).toHaveBeenCalled()
    expect(client.focus).toHaveBeenCalled()
    expect(client.navigate).toHaveBeenCalledWith(`${ORIGIN}/app/projects/p1/chat?session=c1`)
    expect(opened).toEqual([])
  })

  it('marks the tapped item read, with the session’s cookie, before it takes the tab there', async () => {
    const order: string[] = []
    const client = {
      url: `${ORIGIN}/app/projects`,
      focused: true,
      focus: vi.fn(async () => undefined),
      navigate: vi.fn(async () => {
        order.push('navigate')
        return {}
      }),
      postMessage: vi.fn(),
    }
    const { fire, fetchCalls } = boot({
      windows: [client],
      fetchImpl: async () => {
        order.push('read')
        return { ok: true }
      },
    })
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/app/inbox', itemId: 'item-1' } } })
    expect(fetchCalls).toEqual([
      {
        url: '/api/inbox/read',
        init: expect.objectContaining({ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ itemIds: ['item-1'] }) }),
      },
    ])
    expect(order).toEqual(['read', 'navigate'])
  })

  it('still opens the item when the read fails, or when the notification names no item', async () => {
    const client = { url: `${ORIGIN}/app`, focused: true, focus: vi.fn(async () => undefined), navigate: vi.fn(async () => ({})), postMessage: vi.fn() }
    const failing = boot({ windows: [client], fetchImpl: async () => Promise.reject(new Error('offline')) })
    await failing.fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/app/inbox', itemId: 'item-1' } } })
    expect(client.navigate).toHaveBeenCalledTimes(1)

    const silent = boot({ windows: [client] })
    await silent.fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/app/inbox' } } })
    expect(silent.fetchCalls).toEqual([])
    expect(client.navigate).toHaveBeenCalledTimes(2)
  })

  it('asks the page to route itself when the browser refuses to navigate it', async () => {
    const client = {
      url: `${ORIGIN}/app/projects`,
      focus: vi.fn(async () => undefined),
      navigate: vi.fn(async () => {
        throw new Error('not controlled')
      }),
      postMessage: vi.fn(),
    }
    const { fire } = boot({ windows: [client] })
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/app/inbox' } } })
    expect(client.postMessage).toHaveBeenCalledWith({ type: 'navigate', url: '/app/inbox' })
  })

  it('opens a window when none is open, and never to a foreign address', async () => {
    const { fire, opened } = boot()
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: '/app/inbox' } } })
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: 'https://evil.example/' } } })
    expect(opened).toEqual([`${ORIGIN}/app/inbox`, `${ORIGIN}/app/inbox`])
  })

  it('closes the notifications the page names', async () => {
    const { fire, notifications } = boot()
    notifications.push({ tag: 'a', close: vi.fn() }, { tag: 'b', close: vi.fn() })
    await fire('message', { data: { type: 'close-notifications', tags: ['a'] } })
    expect(notifications[0]?.close).toHaveBeenCalled()
    expect(notifications[1]?.close).not.toHaveBeenCalled()
  })

  it('subscribes again and tells the server which address replaced which', async () => {
    const created = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/new', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn() }
    const harness = boot({
      fetchImpl: async (url) =>
        url.endsWith('/config')
          ? { ok: true, json: async () => ({ enabled: true, publicKey: 'AQID' }) }
          : { ok: true },
    })
    harness.scope.registration.pushManager.subscribe.mockResolvedValue(created)
    await harness.fire('pushsubscriptionchange', { oldSubscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/old' } })
    expect(harness.scope.registration.pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true })
    )
    const post = harness.fetchCalls.find((call) => call.url === '/api/notifications/push/devices')
    expect(post?.init).toMatchObject({ method: 'POST', credentials: 'same-origin' })
    expect(JSON.parse(String(post?.init?.body))).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/new',
      keys: { p256dh: 'p', auth: 'a' },
      replaces: 'https://fcm.googleapis.com/fcm/send/old',
    })
  })

  it('does nothing when signed out (the config answers 401), and leaves no orphan subscription when the server refuses', async () => {
    const signedOut = boot({ fetchImpl: async () => ({ ok: false }) })
    await signedOut.fire('pushsubscriptionchange', {})
    expect(signedOut.scope.registration.pushManager.subscribe).not.toHaveBeenCalled()

    const created = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: {} }), unsubscribe: vi.fn(async () => true) }
    const refused = boot({
      fetchImpl: async (url) =>
        url.endsWith('/config') ? { ok: true, json: async () => ({ enabled: true, publicKey: 'AQID' }) } : { ok: false },
    })
    refused.scope.registration.pushManager.subscribe.mockResolvedValue(created)
    await refused.fire('pushsubscriptionchange', { oldSubscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/old' } })
    expect(created.unsubscribe).toHaveBeenCalled()
  })

  it('claims nothing for a change that names no old subscription, and drops the new one', async () => {
    const fresh = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/fresh', keys: {} }), unsubscribe: vi.fn(async () => true) }
    const harness = boot({
      fetchImpl: async (url) =>
        url.endsWith('/config') ? { ok: true, json: async () => ({ enabled: true, publicKey: 'AQID' }) } : { ok: true },
    })
    await harness.fire('pushsubscriptionchange', { newSubscription: fresh })
    expect(harness.fetchCalls.find((call) => call.url === '/api/notifications/push/devices')).toBeUndefined()
    expect(harness.scope.registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(fresh.unsubscribe).toHaveBeenCalled()
  })
})
