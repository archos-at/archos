import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'
import { openPageNamed, openPageRead, pageOpened, typedTextSaved } from '../lib/open-pages'
import { usePageName } from './use-page-name'

const PAGE = '11111111-1111-4111-8111-111111111111'

type Asked = { displayName: string; onConflict?: string }

function named(answer: (asked: Asked) => Response = ({ displayName }) => HttpResponse.json({ id: PAGE, filename: 'Unbenannte Seite.md', displayName })) {
  const sent: string[] = []
  server.use(
    http.patch(`/api/documents/${PAGE}`, async ({ request }) => {
      const asked = (await request.json()) as Asked
      sent.push(asked.displayName)
      return answer(asked)
    })
  )
  const onFailed = vi.fn()
  return { sent, onFailed, ...renderHook(() => usePageName({ id: PAGE, title: 'Unbenannte Seite' }, onFailed)) }
}

describe('usePageName', () => {
  it('keeps a name typed right before the tab closes', async () => {
    const { result, sent } = named()
    act(() => result.current.type('Besprechung'))
    expect(result.current.saving).toBe('unsaved')
    act(() => void window.dispatchEvent(new Event('pagehide')))
    await waitFor(() => expect(sent).toEqual(['Besprechung.md']))
    await waitFor(() => expect(result.current).toMatchObject({ title: 'Besprechung', saving: 'saved' }))
  })

  it('keeps a name typed right before another page is opened', async () => {
    const { result, sent, unmount } = named()
    act(() => result.current.type('Besprechung'))
    unmount()
    await waitFor(() => expect(sent).toEqual(['Besprechung.md']))
  })

  it('is saved before the page is duplicated or moved', async () => {
    const { result, sent } = named()
    act(() => result.current.type('Besprechung'))
    await act(() => typedTextSaved(PAGE))
    expect(sent).toEqual(['Besprechung.md'])
  })

  it('asks for the next free name when the one typed is taken, and is called that', async () => {
    const { result } = named(({ displayName, onConflict }) =>
      onConflict === 'keep_both' ? HttpResponse.json({ id: PAGE, filename: 'Unbenannte Seite.md', displayName: displayName.replace('.md', ' 2.md') }) : HttpResponse.json({ error: 'taken' }, { status: 409 })
    )
    await act(async () => expect(await result.current.rename('Besprechung')).toBe('Besprechung 2'))
    expect(result.current).toMatchObject({ title: 'Besprechung 2', saving: 'saved' })
  })

  it('says when the name could not be saved, and does not claim that it was', async () => {
    const { result, onFailed } = named(() => HttpResponse.json({ error: 'no' }, { status: 403 }))
    await act(async () => void (await result.current.rename('Besprechung')))
    expect(onFailed).toHaveBeenCalledOnce()
    expect(result.current).toMatchObject({ title: 'Unbenannte Seite', saving: 'unsaved' })
  })

  it('shows the name the page was given in the list, by a colleague or by the agent, and does not send it again', async () => {
    const { result, sent } = named()
    act(() => openPageNamed(PAGE, 'Baubesprechung'))
    expect(result.current).toMatchObject({ title: 'Baubesprechung', saving: 'saved' })
    act(() => openPageRead(PAGE, 'Jour fixe', performance.now()))
    expect(result.current).toMatchObject({ title: 'Jour fixe', saving: 'saved' })
    await act(() => typedTextSaved(PAGE))
    expect(sent).toEqual([])
  })

  it('ends on the name of a colleague who renamed the page a moment after', async () => {
    const { result } = named()
    const read = (): void => openPageRead(PAGE, 'Jour fixe', performance.now())
    const refresh = vi.fn(async () => read())
    const closed = pageOpened(PAGE, { flush: async () => undefined, refresh })
    act(() => result.current.type('Baubesprechung'))
    await act(async () => {
      const saved = typedTextSaved(PAGE)
      read()
      await saved
    })
    await waitFor(() => expect(result.current).toMatchObject({ title: 'Jour fixe', saving: 'saved' }))
    expect(refresh).toHaveBeenCalledOnce()
    closed()
  })

  it('goes on being sent after the page is closed, and is shown when it is opened again', async () => {
    let isDown = true
    const answer = ({ displayName }: Asked): Response => (isDown ? HttpResponse.error() : HttpResponse.json({ id: PAGE, filename: 'Unbenannte Seite.md', displayName }))
    const { result, sent, unmount } = named(answer)
    act(() => result.current.type('Besprechung'))
    unmount()
    await waitFor(() => expect(sent).toEqual(['Besprechung.md']))
    const again = renderHook(() => usePageName({ id: PAGE, title: 'Unbenannte Seite' }, vi.fn()))
    expect(again.result.current.title).toBe('Besprechung')
    isDown = false
    act(() => void window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(again.result.current).toMatchObject({ title: 'Besprechung', saving: 'saved' }), { timeout: 5_000 })
    again.unmount()
  })
})
