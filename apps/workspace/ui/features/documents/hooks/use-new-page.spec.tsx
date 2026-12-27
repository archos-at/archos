import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, renderHook, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import { onDocumentsChanged } from '@/lib/documents/document-changes'
import { pageRoute } from './new-page.fixtures'
import { newPageGivenUp, pageJustMade, takeTypedAhead } from '../pages/lib/new-page-opening'
import { useNewPage } from './use-new-page'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
import { toast } from 'sonner'

const onCreated = vi.fn()
const inFolder = () => renderHook(() => useNewPage({ shelf: { projectId: 'proj-1' }, folderId: 'f-open', onCreated }))

const refusing = (status: number, code: string) => server.use(http.post('/api/pages', () => HttpResponse.json({ error: 'no', code }, { status })))

describe('useNewPage', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(newPageGivenUp)

  it('keeps what is typed while the page is made, and hands the page over as it was answered', async () => {
    const route = pageRoute({ held: true })
    server.use(route.handler)
    const { result } = inFolder()
    let pressed: Promise<boolean> = Promise.resolve(false)
    act(() => {
      pressed = result.current.create()
    })
    fireEvent.keyDown(document.body, { key: 'D' })
    fireEvent.keyDown(document.body, { key: 'ü' })
    route.release()
    await act(async () => void (await pressed))
    expect(pageJustMade('page-1')?.contentHash).toBe('h1')
    expect(takeTypedAhead().title).toBe('Dü')
  })

  it('makes one untitled page in the open folder on two presses, busy until it is there, and opens it', async () => {
    const route = pageRoute({ held: true })
    server.use(route.handler)
    const changed = vi.fn()
    const stopListening = onDocumentsChanged(changed)
    const { result } = inFolder()

    let presses: Promise<boolean>[] = []
    act(() => {
      presses = [result.current.create(), result.current.create()]
    })
    expect(result.current.creating).toBe(true)
    await waitFor(() => expect(route.asked).toHaveLength(1))
    expect(onCreated).not.toHaveBeenCalled()

    await act(async () => {
      route.release()
      expect(await Promise.all(presses)).toEqual([true, false])
    })
    stopListening()

    expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Untitled page', folderId: 'f-open' }])
    expect(onCreated).toHaveBeenCalledTimes(1)
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'page-1', folderId: 'f-open' }))
    expect(changed).toHaveBeenCalledTimes(1)
    expect(result.current.creating).toBe(false)
  })

  it('makes it in the folder it is told, and at the root when told so', async () => {
    const route = pageRoute()
    server.use(route.handler)
    const { result } = inFolder()

    await act(async () => void (await result.current.create({ folderId: 'f-other', title: 'Dach' })))
    await act(async () => void (await result.current.create({ folderId: null })))

    expect(route.asked.map(({ folderId, title }) => [folderId, title])).toEqual([['f-other', 'Dach'], [null, 'Untitled page']])
  })

  it('says that the name was screened out, and opens nothing', async () => {
    refusing(422, 'UPLOAD_SCREENED')
    const { result } = inFolder()
    await act(async () => expect(await result.current.create()).toBe(false))
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/keeps files with this name back/i))
    expect(onCreated).not.toHaveBeenCalled()
  })

  it.each([
    [500, 'INTERNAL'],
    [422, 'VALIDATION'],
  ])('says that it failed on %i %s, and can be pressed again', async (status, code) => {
    refusing(status, code)
    const { result } = inFolder()
    await act(async () => expect(await result.current.create()).toBe(false))
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/could not be created/i))
    expect(fireEvent.keyDown(document.body, { key: 'a' })).toBe(true)
    expect(result.current.creating).toBe(false)

    server.use(pageRoute().handler)
    await act(async () => expect(await result.current.create()).toBe(true))
    expect(onCreated).toHaveBeenCalledTimes(1)
  })

  it('opens nothing for a person who has left the place', async () => {
    const route = pageRoute({ held: true })
    server.use(route.handler)
    const { result, unmount } = inFolder()
    let pressed: Promise<boolean> = Promise.resolve(false)
    act(() => {
      pressed = result.current.create()
    })
    await waitFor(() => expect(route.asked).toHaveLength(1))
    unmount()
    route.release()
    expect(await pressed).toBe(true)
    expect(onCreated).not.toHaveBeenCalled()
    expect(pageJustMade('page-1')).toBeNull()
  })
})
