import { beforeEach, describe, expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import type { ChannelFrame } from '@/features/realtime/use-channel'
import type { PageView } from '@/lib/pages/page-wire'
import { createdPage } from '../hooks/new-page.fixtures'
import { pageOpened } from '../pages/lib/open-pages'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { toFileItem } from './file-item'
import { listedAgain, newPageNeverOpened, newPageStarted, startedPageWatchedOn, useNewPagesLeft } from './new-pages-left'

interface Line {
  onFrame: (frame: ChannelFrame) => void
  onOpen: () => void
  onDrop: () => void
}
const lines = vi.hoisted(() => new Map<string, Line>())
vi.mock('@/features/realtime/use-channel', () => ({
  realtimeLink: (channel: string) => ({
    connect: (line: Line) => {
      lines.set(channel, line)
      return () => lines.delete(channel)
    },
  }),
}))

let nextId = 0
let id = ''
let onServer: PageView
let reads = 0
let writtenMeanwhile = false
let binned: string[] = []
let readAs: unknown[] = []

const show = (documentId: string): void =>
  useFilePreviewStore.getState().reveal(toFileItem({ id: documentId, filename: 'Untitled page.md', fileSize: null, contentType: 'text/markdown', status: null, folderId: null, createdAt: '2026-12-23T09:00:00.000Z', authoredBy: 'user' }), {})
const leave = (): void => useFilePreviewStore.getState().close()
const line = (): Line => lines.get(`doc:${id}`)!
const connected = (): void => {
  line().onOpen()
  line().onFrame({ kind: 'welcome', self: { userId: 'me', name: 'Me', kind: 'person' } })
}
const somebodyThere = (userId: string): void =>
  line().onFrame({ kind: 'event', event: { kind: 'presence', peer: { peerId: `peer-${userId}`, userId, name: userId, kind: 'person' }, state: 'here', ttlMs: 1000 } })
const leaving = () => useNewPagesLeft.getState().leaving.get(id)

const startAndOpen = (): void => {
  newPageStarted(id)
  connected()
  show(id)
}
const staysAfterLook = async (): Promise<void> => {
  await waitFor(() => expect(reads).toBe(1))
  await waitFor(() => expect(leaving()).toBeUndefined())
  expect(binned).toEqual([])
}

beforeEach(() => {
  leave()
  id = `page-${++nextId}`
  onServer = createdPage({ id })
  reads = 0
  writtenMeanwhile = false
  binned = []
  readAs = []
  lines.clear()
  window.sessionStorage.clear()
  useNewPagesLeft.setState({ leaving: new Map() })
  server.use(
    http.get('/api/documents/:id/page', () => {
      reads += 1
      return HttpResponse.json({ page: onServer })
    }),
    http.post('/api/documents/:id/bin', async ({ params, request }) => {
      const asked = (await request.json().catch(() => null)) as { ifMatch?: string } | null
      readAs.push(asked?.ifMatch)
      if (writtenMeanwhile) return HttpResponse.json({ error: 'changed', details: { reason: 'page_changed' } }, { status: 409 })
      binned.push(String(params.id))
      return HttpResponse.json({ documentId: params.id, binEntryId: 'b-1', purgeAfter: '2027-01-23T09:00:00.000Z' })
    }),
  )
})

describe('a page made and left with nothing in it', () => {
  it('is out of the listing the moment it is left, and goes to the bin by itself', async () => {
    startAndOpen()
    expect(leaving()).toBeUndefined()
    leave()
    expect(leaving()).toBe('looking')
    await waitFor(() => expect(binned).toEqual([id]))
    await waitFor(() => expect(leaving()).toBe('binned'))
    listedAgain([id])
    expect(leaving()).toBeUndefined()
  })

  it('goes too when the person had left before it was there', async () => {
    newPageNeverOpened(id)
    connected()
    await waitFor(() => expect(binned).toEqual([id]))
  })

  it('goes when the next file is opened from it', async () => {
    startAndOpen()
    show('another-file')
    await waitFor(() => expect(binned).toEqual([id]))
  })

  it('is watched on after the tab was loaded again while it was open', async () => {
    window.sessionStorage.setItem('files.pagesStarted', JSON.stringify([id, 'closed-with-the-tab']))
    startedPageWatchedOn(id)
    expect([...lines.keys()]).toEqual([`doc:${id}`])
    connected()
    show(id)
    leave()
    await waitFor(() => expect(binned).toEqual([id]))
  })
})

describe('a page that stays', () => {
  it.each<[string, Partial<PageView>]>([
    ['a title', { title: 'Protokoll' }],
    ['an icon', { icon: '📐' }],
    ['text', { markdown: 'Besprechung\n' }],
    ['a page inside', { children: [{ id: 'child', title: 'Untitled page', href: '/x', icon: null }] }],
    ['a link to it', { linkedFrom: [{ id: 'other', title: 'Übersicht', href: '/x', icon: null }] }],
  ])('has %s on the server', async (_what, held) => {
    onServer = createdPage({ id, ...held })
    startAndOpen()
    leave()
    await staysAfterLook()
  })

  it.each([
    ['title', { title: 'Protokoll' }],
    ['text', { text: 'Besprechung\n' }],
  ])('has a %s that is still being saved, and never leaves the listing', (_what, typed) => {
    startAndOpen()
    pageOpened(id, { flush: () => new Promise(() => undefined), typed: () => typed })
    leave()
    expect(leaving()).toBeUndefined()
    expect(lines.size).toBe(0)
  })

  it('was opened by somebody else meanwhile', () => {
    startAndOpen()
    somebodyThere('me')
    somebodyThere('colleague')
    leave()
    expect(leaving()).toBeUndefined()
    expect(lines.size).toBe(0)
  })

  it('may have been opened by somebody while nobody could be heard', () => {
    vi.useFakeTimers()
    try {
      startAndOpen()
      line().onDrop()
      vi.advanceTimersByTime(11_000)
      line().onOpen()
      leave()
      expect(leaving()).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('went into the chat', () => {
    startAndOpen()
    useFilePreviewStore.getState().peek()
    leave()
    expect(leaving()).toBeUndefined()
    expect(lines.size).toBe(0)
  })

  it('was written on between the look and the bin: the server is told what was read, and refuses', async () => {
    writtenMeanwhile = true
    startAndOpen()
    leave()
    await waitFor(() => expect(readAs).toEqual([onServer.contentHash]))
    await staysAfterLook()
  })

  it('cannot be read', async () => {
    server.use(
      http.get('/api/documents/:id/page', () => {
        reads += 1
        return new HttpResponse(null, { status: 503 })
      }),
    )
    startAndOpen()
    leave()
    await staysAfterLook()
  })

  it('is any page this person did not just make', () => {
    show(id)
    leave()
    expect(leaving()).toBeUndefined()
  })
})
