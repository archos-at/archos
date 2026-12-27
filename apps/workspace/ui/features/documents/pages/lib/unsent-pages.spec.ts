import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'

const PAGE = '11111111-1111-4111-8111-111111111111'
const ANNA = { userId: 'user_anna', organizationId: 'org_1' }
const BEN = { userId: 'user_ben', organizationId: 'org_1' }
const base = { markdown: 'Dach\n', contentHash: 'h0' }

/** Another opened app on the same device: its own memory, the same store. */
async function openApp() {
  vi.resetModules()
  const { setPageOwner } = await import('@/shared/session/page-owner')
  setPageOwner(ANNA)
  const [store, pages] = [await import('./unsent-store'), await import('./unsent-pages')]
  return { ...store, ...pages }
}

function shelf(signedIn = ANNA) {
  const held = { ...base, saves: 0 }
  server.use(
    http.get('/api/user/session', () => HttpResponse.json(signedIn)),
    http.put(`/api/documents/${PAGE}/page`, async ({ request }) => {
      const { markdown, ifMatch } = (await request.json()) as { markdown: string; ifMatch: string }
      if (ifMatch !== held.contentHash)
        return HttpResponse.json({ error: 'changed', code: 'CONFLICT', details: { reason: 'page_changed', markdown: held.markdown, contentHash: held.contentHash, standing: 'typing' } }, { status: 409 })
      held.saves += 1
      Object.assign(held, { markdown, contentHash: `h${held.saves}` })
      return HttpResponse.json({ saved: { id: PAGE, contentHash: held.contentHash, standing: 'typing', held: [], draftVersionId: null, editedAt: null, editedBy: null } })
    })
  )
  return held
}

const keys = (): string[] => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '').filter((key) => key.startsWith('page-unsent:'))

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const later = (ms: number): void => void vi.mocked(Date.now).mockReturnValue(1_000_000 + ms)

describe('what was typed and never sent', () => {
  it('is sent the next time the app is open, on top of what others wrote', async () => {
    const held = shelf()
    Object.assign(held, { markdown: 'Dach\n\nKran\n', contentHash: 'other' })
    const closed = await openApp()
    closed.keepUnsent(PAGE, 'text', { text: { base, markdown: 'Dach neu\n', sent: null } })
    later(120_000)
    const app = await openApp()
    expect(app.holdsUnsent()).toBe(true)
    await app.sendUnsentOf(ANNA)
    await vi.waitFor(() => expect(held.markdown).toBe('Dach neu\n\nKran\n'))
    await vi.waitFor(() => expect(keys()).toEqual([]))
  })

  it('belongs to the person who typed it', async () => {
    const held = shelf(BEN)
    const closed = await openApp()
    closed.keepUnsent(PAGE, 'text', { text: { base, markdown: 'Dach neu\n', sent: null } })
    later(120_000)
    expect(await (await openApp()).unsentLeftBy(BEN)).toEqual([])
    const app = await openApp()
    await app.sendUnsentOf(ANNA)
    await vi.waitFor(() => expect(app.unsentTextOf(PAGE)?.markdown).toBe('Dach neu\n'))
    expect(held.saves).toBe(0)
    expect(keys()).toHaveLength(1)
  })

  it('is left to the tab that is still open', async () => {
    const other = await openApp()
    other.keepUnsent(PAGE, 'text', { text: { base, markdown: 'Dach neu\n', sent: null } })
    later(1_000)
    expect(await (await openApp()).unsentLeftBy(ANNA)).toEqual([])
    expect(keys()).toHaveLength(1)
  })

  it('is gone from the device after a month and after signing out', async () => {
    const closed = await openApp()
    closed.keepUnsent(PAGE, 'text', { text: { base, markdown: 'Dach neu\n', sent: null } })
    later(31 * 24 * 60 * 60 * 1_000)
    expect(await (await openApp()).unsentLeftBy(ANNA)).toEqual([])
    expect(keys()).toEqual([])

    const app = await openApp()
    app.keepUnsent(PAGE, 'name', { name: 'Besprechung' })
    expect(keys()).toHaveLength(1)
    app.forgetAllUnsent()
    app.keepUnsent(PAGE, 'name', { name: 'Besprechung 2' })
    expect(keys()).toEqual([])
  })
})
