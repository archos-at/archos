import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { readDrawings } from '@/lib/plan-drawings/client'
import { usePlanDrawings } from './use-plan-drawings'

vi.mock('@/lib/plan-drawings/client', () => ({
  copyDrawingsHere: vi.fn(),
  deleteDrawing: vi.fn(),
  readDrawings: vi.fn(async (documentId: string) => ({ documentId, mayDraw: true, drawings: [], versions: [] })),
  saveDrawing: vi.fn(),
}))

const room = () => ({ onDrawingsChanged: () => () => undefined })

describe('drawing on a plan', () => {
  it('goes on when the live connection drops or comes back, and ends with the document', async () => {
    const { result, rerender } = renderHook(({ id, room }) => usePlanDrawings(id, { enabled: true, room }), {
      initialProps: { id: 'a', room: room() },
    })
    await waitFor(() => expect(result.current.mayDraw).toBe(true))
    act(() => result.current.draw(1))
    rerender({ id: 'a', room: room() })
    await waitFor(() => expect(readDrawings).toHaveBeenCalledTimes(2))
    expect(result.current.page).toBe(1)
    rerender({ id: 'b', room: room() })
    await waitFor(() => expect(result.current.page).toBeNull())
  })
})
