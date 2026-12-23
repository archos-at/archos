import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'
import { typedTextSaved } from '../lib/open-pages'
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
    expect(result.current.isSaved).toBe(false)
    act(() => void window.dispatchEvent(new Event('pagehide')))
    await waitFor(() => expect(sent).toEqual(['Besprechung.md']))
    await waitFor(() => expect(result.current).toMatchObject({ title: 'Besprechung', isSaved: true }))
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
    expect(result.current).toMatchObject({ title: 'Besprechung 2', isSaved: true })
  })

  it('says when the name could not be saved, and does not claim that it was', async () => {
    const { result, onFailed } = named(() => HttpResponse.json({ error: 'no' }, { status: 500 }))
    await act(async () => void (await result.current.rename('Besprechung')))
    expect(onFailed).toHaveBeenCalledOnce()
    expect(result.current).toMatchObject({ title: 'Unbenannte Seite', isSaved: false })
  })
})
