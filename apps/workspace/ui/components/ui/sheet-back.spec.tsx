import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'

import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet'

const back = vi.hoisted(() => ({ phone: true, layers: [] as (() => boolean)[] }))
vi.mock('@/hooks/use-is-mobile', async (original) => ({ ...(await original<object>()), useIsMobile: () => back.phone }))
vi.mock('@/shared/navigation/layer-steps', () => ({
  openLayer: (close: () => boolean) => {
    back.layers.push(close)
    return () => void back.layers.splice(back.layers.indexOf(close), 1)
  },
}))

const press = () => act(() => void back.layers.at(-1)?.())

function Window({ title, children }: { title: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" closeLabel="Close">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{title}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  )
}

describe('Back on a phone with a sheet open', () => {
  beforeEach(() => {
    back.phone = true
    back.layers.length = 0
  })

  it('closes the sheet, the one opened last first', () => {
    const view = render(<Window title="Notes" />)
    view.rerender(
      <Window title="Notes">
        <Window title="Note" />
      </Window>
    )

    press()
    expect(screen.queryByRole('dialog', { name: 'Note' })).toBeNull()
    expect(screen.getByText('Notes', { selector: 'h2' })).toBeInTheDocument()
    press()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(back.layers).toHaveLength(0)
  })

  it('takes no step on a desk, or for a sheet nothing can close', () => {
    back.phone = false
    render(<Window title="Notes" />)
    back.phone = true
    render(
      <Sheet open>
        <SheetContent side="bottom" closeLabel="Close">
          <SheetTitle>Held</SheetTitle>
          <SheetDescription>Held</SheetDescription>
        </SheetContent>
      </Sheet>
    )
    expect(back.layers).toHaveLength(0)
  })
})
