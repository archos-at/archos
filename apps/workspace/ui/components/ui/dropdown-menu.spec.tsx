import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen } from '@/test-utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'

const trigger = (): HTMLElement => screen.getByRole('button', { name: 'Add', hidden: true })
const menu = (): HTMLElement | null => screen.queryByRole('menu')

function Menu({ onPick = vi.fn(), ...root }: { onPick?: () => void; open?: boolean; modal?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <DropdownMenu {...root}>
      <DropdownMenuTrigger>Add</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={onPick}>Choose a file</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

describe('a menu opened by touch', () => {
  test('opens when the finger lifts, so that the same tap cannot pick what appears under it', () => {
    render(<Menu />)
    fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'touch' })
    expect(menu()).not.toBeInTheDocument()

    fireEvent.pointerUp(trigger(), { button: 0, pointerType: 'touch' })
    fireEvent.click(trigger())
    expect(menu()).toBeInTheDocument()
  })

  test('closes on the next tap where the page beside it stays usable', () => {
    render(<Menu modal={false} />)
    for (const open of [true, false, true]) {
      fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'touch' })
      fireEvent.click(trigger())
      expect(menu() !== null).toBe(open)
    }
  })

  test('stays closed where the finger went on to scroll', () => {
    render(<Menu />)
    fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'touch' })
    fireEvent.pointerCancel(trigger(), { pointerType: 'touch' })
    expect(menu()).not.toBeInTheDocument()
  })

  test('tells an owner who holds the state', () => {
    const changed = vi.fn()
    function Owner() {
      const [open, setOpen] = useState(false)
      return <Menu open={open} onOpenChange={(next) => (changed(next), setOpen(next))} />
    }
    render(<Owner />)
    fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'touch' })
    fireEvent.click(trigger())
    expect(changed.mock.calls).toEqual([[true]])
    expect(menu()).toBeInTheDocument()
  })
})

test('a mouse opens it on the press, and a click picks', async () => {
  const onPick = vi.fn()
  render(<Menu onPick={onPick} />)
  fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'mouse' })
  expect(menu()).toBeInTheDocument()
  fireEvent.click(trigger())
  expect(menu()).toBeInTheDocument()

  await userEvent.click(screen.getByRole('menuitem'))
  expect(onPick).toHaveBeenCalledOnce()
  expect(menu()).not.toBeInTheDocument()
})
