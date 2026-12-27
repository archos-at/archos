import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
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

describe('ActionMenu entries that move the focus themselves', () => {
  it.each(['context', 'dropdown'] as const)('leave it where they put it in a %s menu', async (mode) => {
    function Fixture() {
      const panel = useRef<HTMLInputElement>(null)
      return (
        <>
          <input aria-label="Properties" ref={panel} />
          <ActionMenu
            mode={mode}
            trigger={<button type="button">Model</button>}
            entries={[
              { type: 'item', id: 'properties', label: 'Show properties', movesFocus: true, onSelect: () => requestAnimationFrame(() => panel.current?.focus()) },
            ]}
          >
            <button type="button">Model</button>
          </ActionMenu>
        </>
      )
    }
    const user = userEvent.setup()
    render(<Fixture />)
    const model = screen.getByRole('button', { name: 'Model' })
    model.focus()
    if (mode === 'context') fireEvent.contextMenu(model)
    else await user.click(model)

    await user.click(await screen.findByRole('menuitem', { name: 'Show properties' }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(screen.getByRole('textbox', { name: 'Properties' })).toHaveFocus()
  })
})
