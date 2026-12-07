import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@/test-utils'
import { ActionMenu, type ActionMenuEntry } from './action-menu'

const ENTRIES: ActionMenuEntry[] = [
  { type: 'item', id: 'open', label: 'Open', onSelect: vi.fn(), testId: 'action-open' },
  { type: 'separator' },
  {
    type: 'item',
    id: 'delete',
    label: 'Delete…',
    variant: 'destructive',
    onSelect: vi.fn(),
    testId: 'action-delete',
  },
]

describe('ActionMenu', () => {
  it('keeps the context host for a caller that builds its entries on the first right-click', async () => {
    function Lazy() {
      const [entries, setEntries] = useState<ActionMenuEntry[]>([])
      return (
        <ActionMenu
          mode="context"
          entries={entries}
          keepHost
          onOpenChange={(open) => {
            if (open) setEntries(ENTRIES)
          }}
        >
          <p>Canvas</p>
        </ActionMenu>
      )
    }
    render(<Lazy />)
    const canvas = screen.getByText('Canvas')

    fireEvent.contextMenu(canvas)

    expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(screen.getByText('Canvas')).toBe(canvas)
  })
})

describe('ActionMenu nested in another context menu', () => {
  it('a long press opens only the innermost menu', async () => {
    vi.useFakeTimers()
    try {
      render(
        <ActionMenu mode="context" entries={[{ type: 'item', id: 'outer', label: 'New folder', testId: 'outer' }]}>
          <ActionMenu mode="context" entries={[{ type: 'item', id: 'inner', label: 'Rename', testId: 'inner' }]}>
            <span>Plan.pdf</span>
          </ActionMenu>
        </ActionMenu>,
      )
      fireEvent.pointerDown(screen.getByText('Plan.pdf'), { pointerType: 'touch', clientX: 10, clientY: 10 })
      await act(async () => {
        vi.advanceTimersByTime(800)
      })

      expect(screen.getByTestId('inner')).toBeInTheDocument()
      expect(screen.queryByTestId('outer')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
