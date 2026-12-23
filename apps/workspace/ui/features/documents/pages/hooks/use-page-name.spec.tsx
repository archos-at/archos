import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'
import { typedTextSaved } from '../lib/open-pages'
import { usePageName } from './use-page-name'

const PAGE = '11111111-1111-4111-8111-111111111111'

function named(answer: () => Response = () => HttpResponse.json({})) {
  const sent: string[] = []
  server.use(
    http.patch(`/api/documents/${PAGE}`, async ({ request }) => {
      sent.push(((await request.json()) as { displayName: string }).displayName)
      return answer()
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

  it('says when the name could not be saved, and does not claim that it was', async () => {
    const { result, onFailed } = named(() => HttpResponse.json({ error: 'no' }, { status: 500 }))
    act(() => result.current.rename('Besprechung'))
    await waitFor(() => expect(onFailed).toHaveBeenCalledOnce())
    expect(result.current).toMatchObject({ title: 'Unbenannte Seite', isSaved: false })
  })
})
