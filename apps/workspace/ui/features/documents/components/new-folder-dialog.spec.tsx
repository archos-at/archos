import { useState, type JSX } from 'react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { NewFolderDialog } from './new-folder-dialog'

function Rename({ from }: { from: string }): JSX.Element {
  const [name, setName] = useState(from)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <NewFolderDialog
        open={open}
        onOpenChange={setOpen}
        label="Rename"
        initialName={name}
        onCreate={async (next) => {
          setName(next)
          return true
        }}
      />
    </>
  )
}

const input = () => screen.findByTestId('listing-new-folder-input')
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

describe('NewFolderDialog', () => {
  it('opens on the current name again after a rename', async () => {
    render(<Rename from="Brandschutz" />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.clear(await input())
    await userEvent.type(await input(), 'Fluchtwege{Enter}')
    await closed()

    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(await input()).toHaveValue('Fluchtwege')
  })

  it('opens on the current name again after a rename that was cancelled', async () => {
    render(<Rename from="Brandschutz" />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.type(await input(), ' alt')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await closed()

    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(await input()).toHaveValue('Brandschutz')
  })
})
