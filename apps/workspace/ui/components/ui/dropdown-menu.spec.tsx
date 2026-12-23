import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'

const isOpen = (): boolean => screen.queryByRole('menu') !== null

function showMenu(onOpenChange?: (open: boolean) => void): HTMLElement {
  render(
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger>Add</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Import</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  return screen.getByText('Add')
}

describe('a menu’s trigger', () => {
  it('waits for the whole tap of a finger, so that no entry slides under it', () => {
    const trigger = showMenu()
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'touch' })
    expect(isOpen()).toBe(false)
    fireEvent.pointerUp(trigger, { button: 0, pointerType: 'touch' })
    fireEvent.click(trigger)
    expect(isOpen()).toBe(true)
  })

  it('opens as a mouse button goes down, and the click that follows does not close it', () => {
    const changed = vi.fn()
    const trigger = showMenu(changed)
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    expect(isOpen()).toBe(true)
    fireEvent.click(trigger)
    expect(changed.mock.calls).toEqual([[true]])
  })

  it('opens from the keyboard', () => {
    fireEvent.keyDown(showMenu(), { key: 'Enter' })
    expect(isOpen()).toBe(true)
  })
})
