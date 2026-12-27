import { useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ActionMenu } from './action-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  type DialogMobilePresentation,
} from './dialog'
import { SHEET_DISMISS_DISTANCE_PX } from './sheet-pull'

function renderDialog(
  props: {
    className?: string
    fullScreenOnMobile?: boolean
    mobilePresentation?: DialogMobilePresentation
    showCloseButton?: boolean
  } = {}
) {
  const onOpenChange = vi.fn()
  const Harness = () => {
    const [open, setOpen] = useState(true)
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          onOpenChange(next)
          setOpen(next)
        }}
      >
        <DialogContent closeLabel="Schließen" {...props}>
          <DialogTitle>Ordner umbenennen</DialogTitle>
          <DialogDescription>Der neue Name gilt für alle.</DialogDescription>
          <DialogFooter>
            <button type="button">Abbrechen</button>
            <button type="button">Umbenennen</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }
  render(<Harness />)
  return { onOpenChange, content: () => screen.queryByRole('dialog') }
}

const grabber = () => document.querySelector<HTMLElement>('[data-slot="dialog-grabber"]')

describe('DialogContent on a phone', () => {
  it.each(['h-[90dvh] w-[95vw]', 'inset-0 rounded-none p-0', 'top-[30%] translate-y-0'])(
    'leaves a dialog that lays itself out (%s) alone',
    (className) => {
      const { content } = renderDialog({ className })
      const dialog = content()!

      expect(dialog).toHaveAttribute('data-mobile-presentation', 'none')
      expect(dialog.className).not.toMatch(/(?:^|\s)phone:/)
      expect(grabber()).toBeNull()
    }
  )
})

describe('focus on open', () => {
  const pointer = (coarse: boolean) =>
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: coarse && query === '(pointer: coarse)',
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList
    )

  function renderWithField() {
    render(
      <Dialog open onOpenChange={() => {}}>
        <DialogContent closeLabel="Schließen">
          <DialogTitle>Ordner umbenennen</DialogTitle>
          <DialogDescription>Der neue Name gilt für alle.</DialogDescription>
          <input aria-label="Name" />
        </DialogContent>
      </Dialog>
    )
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lands on the dialog, not its field, under a finger: no keyboard over the sheet', () => {
    pointer(true)
    renderWithField()

    expect(screen.getByRole('dialog')).toHaveFocus()
  })
})

describe('focus on close, where the dialog has no trigger of its own', () => {
  function Opened({ openers, onCloseAutoFocus }: { openers: (open: () => void) => ReactNode; onCloseAutoFocus?: (event: Event) => void }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        {openers(() => setOpen(true))}
        <button type="button">Daneben</button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
            <DialogTitle>Ordner löschen?</DialogTitle>
          </DialogContent>
        </Dialog>
      </>
    )
  }
  const button = (open: () => void) => (
    <button type="button" onClick={open}>
      Löschen
    </button>
  )
  const closeAgain = async () => {
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  }

  it('goes back to the button that opened it', async () => {
    render(<Opened openers={button} />)
    await userEvent.click(screen.getByText('Löschen'))
    await closeAgain()

    await waitFor(() => expect(screen.getByText('Löschen')).toHaveFocus())
  })

  it('goes back to the button of the menu it was picked in', async () => {
    const menu = (open: () => void) => (
      <ActionMenu
        mode="dropdown"
        trigger={<button type="button">Mehr</button>}
        entries={[{ type: 'item', id: 'delete', label: 'Löschen', movesFocus: true, onSelect: open }]}
      />
    )
    render(<Opened openers={menu} />)
    await userEvent.click(screen.getByText('Mehr'))
    await userEvent.click(await screen.findByText('Löschen'))
    await closeAgain()

    await waitFor(() => expect(screen.getByText('Mehr')).toHaveFocus())
  })

  it('stays where the caller put it', async () => {
    render(<Opened openers={button} onCloseAutoFocus={() => screen.getByText('Daneben').focus()} />)
    await userEvent.click(screen.getByText('Löschen'))
    await closeAgain()

    await waitFor(() => expect(screen.getByText('Daneben')).toHaveFocus())
  })
})

describe('the grabber pulls', () => {
  const pull = (distance: number) => {
    const handle = grabber()!
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 10 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 10 + distance / 2 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 10 + distance })
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 10 + distance })
  }

  it('closes the dialog when pulled past the commit distance', () => {
    const { onOpenChange } = renderDialog()

    act(() => pull(SHEET_DISMISS_DISTANCE_PX + 30))

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('stays open when the pull falls short', () => {
    const { onOpenChange, content } = renderDialog()

    const handle = grabber()!
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 10 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 40 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 40 })
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 40 })

    expect(onOpenChange).not.toHaveBeenCalled()
    expect(content()).toBeInTheDocument()
  })
})
