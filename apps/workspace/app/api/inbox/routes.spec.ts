// @disk-inputs: public/sw.js
/**
 * @vitest-environment node
 */

import { createRequire } from 'node:module'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SESSION = vi.hoisted(() => ({
  userId: 'user_1',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  email: 'anna@example.test',
  name: 'Anna',
  role: 'member',
  permissions: [] as string[],
  accessToken: '',
  featureFlags: null,
}))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => SESSION) }))

const RESULT = { affected: 1, pending: 2 }
vi.mock('@/lib/inbox/inbox-snooze', () => ({ snoozeItem: vi.fn(async () => RESULT) }))
vi.mock('@/lib/inbox/service', () => ({
  INBOX_LIST_LIMIT: 50,
  listInbox: vi.fn(async () => ({ items: [], pending: 2, counts: { requests: 1, news: 0, unread: 2 }, hasMore: true, nextCursor: 'next' })),
  markRead: vi.fn(async () => RESULT),
  markAllRead: vi.fn(async () => RESULT),
  markNewsRead: vi.fn(async () => RESULT),
  unsnoozeItem: vi.fn(async () => RESULT),
  markAnchorItemsReadFor: vi.fn(async () => RESULT),
  markMarksSetReadFor: vi.fn(async () => RESULT),
  markRevisionReadFor: vi.fn(async () => RESULT),
  unreadAnchorsFor: vi.fn(async () => ({ anchorIds: ['mark-4', 'mark-7'] })),
  markUnread: vi.fn(async () => RESULT),
  archiveItem: vi.fn(async () => RESULT),
  unarchiveItem: vi.fn(async () => RESULT),
  archiveAll: vi.fn(async () => ({ ...RESULT, archivedAt: '2026-11-24T10:00:00.000Z' })),
  unarchiveAll: vi.fn(async () => RESULT),
  getInboxSummary: vi.fn(async () => ({ pending: 2 })),
}))

import {
  archiveAll,
  markAllRead,
  markAnchorItemsReadFor,
  markMarksSetReadFor,
  markNewsRead,
  unsnoozeItem,
  markRead,
  markRevisionReadFor,
  unarchiveAll,
  unreadAnchorsFor,
} from '@/lib/inbox/service'
import { snoozeItem } from '@/lib/inbox/inbox-snooze'
import { INBOX_READ_PATH } from '@/lib/inbox/client'
import { GET as list } from './route'
import { POST as read } from './read/route'
import { POST as unread } from './unread/route'
import { GET as unreadAnchors } from './unread-anchors/route'
import { GET as summary } from './summary/route'
import { DELETE as unarchive, POST as archive } from './[id]/archive/route'
import { DELETE as restoreAll, POST as emptyInbox } from './archive/route'
import { DELETE as unsnooze, POST as snooze } from './[id]/snooze/route'

type Handler = (request: Request, context?: { params?: Promise<Record<string, string>> }) => Promise<Response>
const ROUTES: Array<{ pattern: RegExp; method: string; handler: Handler }> = [
  { pattern: /^\/api\/inbox$/, method: 'GET', handler: list },
  { pattern: /^\/api\/inbox\/summary$/, method: 'GET', handler: summary },
  { pattern: /^\/api\/inbox\/read$/, method: 'POST', handler: read },
  { pattern: /^\/api\/inbox\/unread$/, method: 'POST', handler: unread },
  { pattern: /^\/api\/inbox\/unread-anchors$/, method: 'GET', handler: unreadAnchors },
  { pattern: /^\/api\/inbox\/archive$/, method: 'POST', handler: emptyInbox },
  { pattern: /^\/api\/inbox\/archive$/, method: 'DELETE', handler: restoreAll },
  { pattern: /^\/api\/inbox\/([^/]+)\/archive$/, method: 'POST', handler: archive },
  { pattern: /^\/api\/inbox\/([^/]+)\/archive$/, method: 'DELETE', handler: unarchive },
  { pattern: /^\/api\/inbox\/([^/]+)\/snooze$/, method: 'POST', handler: snooze },
  { pattern: /^\/api\/inbox\/([^/]+)\/snooze$/, method: 'DELETE', handler: unsnooze },
]

async function serve(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, 'https://grid.test')
  const method = init?.method ?? 'GET'
  const route = ROUTES.find((entry) => entry.pattern.test(url.pathname) && entry.method === method)
  if (!route) throw new Error(`no route for ${method} ${url.pathname}`)
  const matched = route.pattern.exec(url.pathname) as RegExpExecArray
  return route.handler(new Request(url, init), { params: Promise.resolve({ id: decodeURIComponent(matched[1] ?? '') }) })
}

const worker = createRequire(import.meta.url)(join(process.cwd(), 'public', 'sw.js')) as {
  register: (scope: object) => void
}
const ITEM = '00000000-0000-4000-8000-000000000001'

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllGlobals())

describe('POST /api/inbox/read', () => {
  it('refuses an anchor on anything but a document, and a body that is two shapes at once', async () => {
    const send = (body: unknown) =>
      serve(INBOX_READ_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect((await send({ resourceType: 'conversation', resourceId: 'c1', anchorId: 'm1' })).status).toBe(400)
    expect((await send({ all: true, itemIds: [ITEM] })).status).toBe(400)
    expect((await send({ resourceType: 'conversation', resourceId: 'c1', marksSet: true })).status).toBe(400)
    expect((await send({ resourceType: 'document', resourceId: 'd1', marksSet: false })).status).toBe(400)
    expect((await send({ resourceType: 'document', resourceId: 'd1', marksSet: true, revisionOpened: true })).status).toBe(400)
    expect(markMarksSetReadFor).not.toHaveBeenCalled()
    expect(markRevisionReadFor).not.toHaveBeenCalled()
    expect(markAnchorItemsReadFor).not.toHaveBeenCalled()
    expect(markAllRead).not.toHaveBeenCalled()
  })

  it('reads all the news on its own word, and not together with everything', async () => {
    const send = (body: unknown) =>
      serve(INBOX_READ_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const upTo = '2026-12-22T08:00:00.123Z'
    expect((await send({ news: true, upTo })).status).toBe(200)
    expect(markNewsRead).toHaveBeenCalledExactlyOnceWith(expect.anything(), upTo)
    expect((await send({ news: true })).status).toBe(400)
    expect((await send({ news: true, upTo, all: true })).status).toBe(400)
  })

  it('reads a document’s rows about a new Fassung when that Fassung is opened', async () => {
    const response = await serve(INBOX_READ_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceType: 'document', resourceId: 'd1', revisionOpened: true }),
    })
    expect(response.status).toBe(200)
    expect(markRevisionReadFor).toHaveBeenCalledWith(expect.objectContaining({ userId: SESSION.userId }), 'd1')
    expect(markMarksSetReadFor).not.toHaveBeenCalled()
  })

  it('is where a tapped notification marks its item read, before the item opens', async () => {
    const listeners: Record<string, (event: Record<string, unknown>) => void> = {}
    const openWindow = vi.fn(async () => undefined)
    const fetchCalls: string[] = []
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
      fetchCalls.push(path)
      return serve(path, init)
    })
    worker.register({
      location: { origin: 'https://grid.test' },
      addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => {
        listeners[type] = listener
      },
      clients: { matchAll: vi.fn(async () => []), openWindow },
      registration: {},
    })
    let pending: Promise<unknown> = Promise.resolve()
    listeners.notificationclick?.({
      notification: { close: vi.fn(), data: { url: '/app/inbox', itemId: ITEM } },
      waitUntil: (promise: Promise<unknown>) => (pending = promise),
    })
    await pending
    expect(fetchCalls).toEqual([INBOX_READ_PATH])
    expect(markRead).toHaveBeenCalledWith(SESSION, [ITEM])
    expect(openWindow).toHaveBeenCalledWith('https://grid.test/app/inbox')
  })
})

describe('GET /api/inbox/unread-anchors', () => {
  it('refuses an anchored resource that is not a document, and a missing one', async () => {
    expect((await serve('/api/inbox/unread-anchors?resourceType=conversation&resourceId=c1')).status).toBe(400)
    expect((await serve('/api/inbox/unread-anchors?resourceType=document')).status).toBe(400)
    expect(unreadAnchorsFor).not.toHaveBeenCalled()
  })
})

describe('/api/inbox/archive', () => {
  it('refuses to empty without { all: true }, and to undo without a time', async () => {
    const send = (method: string, body: unknown) =>
      serve('/api/inbox/archive', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect((await send('POST', {})).status).toBe(400)
    expect((await send('DELETE', { archivedAt: 'yesterday' })).status).toBe(400)
    expect(archiveAll).not.toHaveBeenCalled()
    expect(unarchiveAll).not.toHaveBeenCalled()
  })
})

describe('/api/inbox/[id]/snooze', () => {
  const send = (method: string, body?: unknown) =>
    serve(`/api/inbox/${ITEM}/snooze`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })

  it('takes a moment with its zone and nothing else, and brings the item back', async () => {
    const until = '2026-12-23T07:00:00.000Z'
    expect((await send('POST', { until })).status).toBe(200)
    expect(snoozeItem).toHaveBeenCalledExactlyOnceWith(expect.anything(), ITEM, until)
    expect((await send('POST', { until: 'tomorrow' })).status).toBe(400)
    expect((await send('POST', {})).status).toBe(400)
    expect((await send('DELETE')).status).toBe(200)
    expect(unsnoozeItem).toHaveBeenCalledExactlyOnceWith(expect.anything(), ITEM)
  })
})

describe('POST /api/inbox/archive', () => {
  it('finishes the news up to what the person saw, and says which of the two it means', async () => {
    const send = (body: unknown) => serve('/api/inbox/archive', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const upTo = '2026-12-22T08:00:00.123Z'
    expect((await send({ news: true, upTo })).status).toBe(200)
    expect(archiveAll).toHaveBeenLastCalledWith(expect.anything(), { newsUpTo: upTo })
    expect((await send({ news: true })).status).toBe(400)
    expect((await send({ news: true, upTo, all: true })).status).toBe(400)
  })
})
