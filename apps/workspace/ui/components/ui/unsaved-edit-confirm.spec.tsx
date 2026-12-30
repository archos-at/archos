import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { useTypedTextGuard } from './unsaved-edit-confirm'

const closed = vi.fn()

function Window({ standing = '' }: { standing?: string }) {
  const [open, setOpen] = useState(true)
  const close = (next: boolean): void => {
    setOpen(next)
    if (!next) closed()
  }
  const guard = useTypedTextGuard(close)
  return (
    <>
    <Dialog open={open} onOpenChange={guard.onOpenChange}>
      <DialogContent onInputCapture={guard.onInputCapture}>
        <DialogTitle>New project</DialogTitle>
        <DialogDescription>Its name</DialogDescription>
        <input aria-label="Name" defaultValue={standing} />
        <input aria-label="Find" enterKeyHint="search" />
        <button type="button" onClick={() => close(false)}>
          Cancel
        </button>
      </DialogContent>
    </Dialog>
    {guard.question}
    </>
  )
}

const question = () => screen.queryByTestId('unsaved-edit-confirm')

describe('a window somebody has typed in', () => {
  beforeEach(() => closed.mockClear())

  it('asks before Escape or its cross drops the text, and closes on a yes', async () => {
    const user = userEvent.setup()
    render(<Window />)
    await user.type(screen.getByLabelText('Name'), 'Kindergarten')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(question()).toBeInTheDocument())
    expect(closed).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(question()).not.toBeInTheDocument())
    expect(screen.getByLabelText('Name')).toHaveValue('Kindergarten')

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(await screen.findByTestId('unsaved-edit-confirm'))
    expect(closed).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(question()).not.toBeInTheDocument())
  })

  it('closes at once when nothing was typed, the text was taken out again, or only a search was', async () => {
    const user = userEvent.setup()
    render(<Window standing="Stands there already" />)
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Find'), 'anna')
    await user.keyboard('{Escape}')
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('takes its own Cancel at its word', async () => {
    const user = userEvent.setup()
    render(<Window />)
    await user.type(screen.getByLabelText('Name'), 'Kindergarten')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(closed).toHaveBeenCalledTimes(1)
    expect(question()).not.toBeInTheDocument()
  })
})
