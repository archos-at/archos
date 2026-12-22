import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { CommandDialog, CommandInput } from './command'

function Opened() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Search</button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Search">
        <CommandInput placeholder="Find" />
      </CommandDialog>
    </>
  )
}

it('gives the focus back to what opened it when it closes', async () => {
  const user = userEvent.setup()
  render(<Opened />)
  const opener = screen.getByRole('button', { name: 'Search' })
  await user.click(opener)
  await waitFor(() => expect(screen.getByPlaceholderText('Find')).toHaveFocus())
  await user.keyboard('{Escape}')
  await waitFor(() => expect(opener).toHaveFocus())
})

it('has the focus in its field before the tap that opened it ends, since iOS brings the keyboard up only then', () => {
  const real = window.matchMedia.bind(window)
  const coarse = vi
    .spyOn(window, 'matchMedia')
    .mockImplementation((query) => Object.assign(real(query), query === '(pointer: coarse)' ? { matches: true } : {}))
  render(<Opened />)
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(screen.getByPlaceholderText('Find')).toHaveFocus()
  coarse.mockRestore()
})
