import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import { OfficeServerReach } from '@/components/shell/office-server-reach'
import { useServerOrigin } from './use-server-origin'

const originOf = (id: string) => ({ serverName: 'Server', path: `Projekte/${id}.pdf`, at: `/server/${id}.pdf`, modified: '2026-10-01T08:00:00.000Z', keptAt: '2026-10-01T08:00:00.000Z', keptBy: 'user', versionId: null })

vi.mock('@/adapters/api/file-server-client', () => ({
  askServerOrigin: (id: string) => (id === 'first' ? Promise.resolve({ origin: originOf(id), standing: { state: 'same', modified: '2026-10-01T08:00:00.000Z', likely: null } }) : new Promise(() => {})),
  fileIntoProject: vi.fn(),
}))

it.each([true, false])('says nothing about the next document that was said about the one before, linked to the server or not: %s', async (linked) => {
  vi.stubGlobal('fetch', async (url: string) => {
    const id = url.split('/')[3]
    return Response.json({ serverOrigin: originOf(id), serverLinked: id === 'first' || linked })
  })
  const onTaken = vi.fn()
  const { result, rerender } = renderHook(({ id }) => useServerOrigin('project', { id, filename: `${id}.pdf` }, onTaken), { initialProps: { id: 'first' } })
  await waitFor(() => expect(result.current?.standing?.state).toBe('same'))
  rerender({ id: 'next' })
  expect(result.current).toBeUndefined()
  await waitFor(() => expect(result.current?.origin?.path).toBe('Projekte/next.pdf'))
  expect(result.current?.standing).toBeNull()
})

it('asks nothing in an office that has no server of its own to link', () => {
  const asked = vi.fn()
  vi.stubGlobal('fetch', asked)
  const wrapper = ({ children }: { children: ReactNode }) => <OfficeServerReach open={false}>{children}</OfficeServerReach>
  const { result } = renderHook(() => useServerOrigin('project', { id: 'first', filename: 'first.pdf' }, vi.fn()), { wrapper })
  expect(result.current).toBeNull()
  expect(asked).not.toHaveBeenCalled()
})
