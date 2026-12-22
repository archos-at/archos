import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { CommandDialog, CommandInput } from './command'

function Opened() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Search</button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Search">
        <CommandInput placeholder="Find" autoFocus />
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
