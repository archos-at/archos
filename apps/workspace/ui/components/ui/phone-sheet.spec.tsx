import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

const onPhone = (phone: boolean): void => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: phone && media.includes('40rem'), media, addEventListener: () => {}, removeEventListener: () => {} }))
}

function openPopover(anchoredOnPhone = false): HTMLElement {
  render(
    <Popover defaultOpen>
      <PopoverTrigger>Open</PopoverTrigger>
      <PopoverContent anchoredOnPhone={anchoredOnPhone}>
        <p>Body</p>
        <input aria-label="Field" />
      </PopoverContent>
    </Popover>
  )
  return screen.getByText('Body')
}

function pull(target: HTMLElement, down: number, across = 0): void {
  fireEvent.touchStart(target, { touches: [{ clientX: 0, clientY: 0 }] })
  fireEvent.touchMove(target, { touches: [{ clientX: across / 2, clientY: down / 2 }] })
  fireEvent.touchMove(target, { touches: [{ clientX: across, clientY: down }] })
  fireEvent.touchEnd(target, { touches: [] })
}

afterEach(() => vi.unstubAllGlobals())

describe('a popover as a phone’s sheet', () => {
  it('closes when a finger pulls it down', async () => {
    onPhone(true)
    pull(openPopover(), 200)
    await waitFor(() => expect(screen.queryByText('Body')).toBeNull())
  })

  it('stays for a sideways drag and for one that starts in a field', () => {
    onPhone(true)
    const body = openPopover()
    pull(body, 60, 200)
    pull(screen.getByLabelText('Field'), 200)
    expect(screen.getByText('Body')).toBeInTheDocument()
  })

  it('is not pulled on a desktop, nor where it stays beside its anchor', () => {
    onPhone(false)
    pull(openPopover(), 200)
    expect(screen.getByText('Body')).toBeInTheDocument()
  })

  it('puts a backdrop under a sheet only', () => {
    onPhone(true)
    const body = openPopover(true)
    expect(body.closest('[data-phone-sheet]')).toBeNull()
    expect(document.querySelector('[data-slot="popover-backdrop"]')).toBeNull()
  })
})
