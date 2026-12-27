import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'
import { usePageName } from './use-page-name'
import { useStarterTitle } from './use-starter-title'

const PAGE = '11111111-1111-4111-8111-111111111111'

function untitledPage() {
  server.use(
    http.patch(`/api/documents/${PAGE}`, async ({ request }) => {
      const { displayName } = (await request.json()) as { displayName: string }
      return HttpResponse.json({ id: PAGE, filename: 'Unbenannte Seite 29.md', displayName })
    })
  )
  const { result } = renderHook(() => {
    const name = usePageName({ id: PAGE, title: 'Unbenannte Seite 29' }, vi.fn())
    return { name, starter: useStarterTitle(PAGE, name.rename) }
  })
  const isCalled = (title: string): Promise<void> => waitFor(() => expect(result.current.name).toMatchObject({ title, saving: 'saved' }))
  return { result, isCalled }
}

it('takes the title of a starter back with its text, and gives it again on redo', async () => {
  const { result, isCalled } = untitledPage()
  act(() => result.current.starter.onStarted('Besprechung 23.12.2026'))
  await isCalled('Besprechung 23.12.2026')
  act(() => result.current.starter.onTakenBack())
  await isCalled('Unbenannte Seite 29')
  act(() => result.current.starter.onStarted('Besprechung 23.12.2026'))
  await isCalled('Besprechung 23.12.2026')
})

it('takes it back even when the undo comes before the title was saved', async () => {
  const { result, isCalled } = untitledPage()
  act(() => {
    result.current.starter.onStarted('Besprechung')
    result.current.starter.onTakenBack()
  })
  await act(async () => new Promise((settled) => setTimeout(settled, 50)))
  await isCalled('Unbenannte Seite 29')
})

it('leaves a title that was changed since', async () => {
  const { result, isCalled } = untitledPage()
  act(() => result.current.starter.onStarted('Besprechung'))
  await isCalled('Besprechung')
  await act(async () => void (await result.current.name.rename('Besprechung Dach')))
  act(() => result.current.starter.onTakenBack())
  await act(async () => new Promise((settled) => setTimeout(settled, 50)))
  await isCalled('Besprechung Dach')
})
