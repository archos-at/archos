import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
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
  it('opens the same items from a dropdown trigger and from a right-click', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <ActionMenu mode="dropdown" entries={ENTRIES} trigger={<button type="button">More</button>} />,
    )

    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(await screen.findByTestId('action-open')).toHaveTextContent('Open')
    expect(screen.getByTestId('action-delete')).toHaveAttribute('data-variant', 'destructive')

    rerender(
      <ActionMenu mode="context" entries={ENTRIES}>
        <p>Canvas</p>
      </ActionMenu>,
    )

    fireEvent.contextMenu(screen.getByText('Canvas'))
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete…' })).toHaveAttribute(
      'data-variant',
      'destructive',
    )
  })

  it('hands an item its click label, so a click on it is attributable', async () => {
    const user = userEvent.setup()
    render(
      <ActionMenu
        mode="dropdown"
        entries={[
          { type: 'item', id: 'open', label: 'Open', attr: 'document-open', testId: 'action-open' },
          { type: 'item', id: 'link', label: 'Link', href: '/x', attr: 'document-link' },
        ]}
        trigger={<button type="button">More</button>}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(await screen.findByTestId('action-open')).toHaveAttribute('data-attr', 'document-open')
    expect(screen.getByRole('menuitem', { name: 'Link' })).toHaveAttribute('data-attr', 'document-link')
  })

  it('renders nothing when a dropdown has nothing to offer', () => {
    const { container } = render(
      <ActionMenu mode="dropdown" entries={[]} trigger={<button type="button">More</button>} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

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

  it('opens a dropdown whose caller holds it open', async () => {
    render(
      <ActionMenu
        mode="dropdown"
        entries={ENTRIES}
        open
        onOpenChange={vi.fn()}
        trigger={<button type="button">More</button>}
      />,
    )
    expect(await screen.findByTestId('action-open')).toHaveTextContent('Open')
  })

  it('still renders the canvas when a context menu has nothing to offer', () => {
    render(
      <ActionMenu mode="context" entries={[]}>
        <p>Canvas</p>
      </ActionMenu>,
    )
    expect(screen.getByText('Canvas')).toBeInTheDocument()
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
