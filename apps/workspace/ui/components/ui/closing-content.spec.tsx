import { useState, type JSX } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

import { ConfirmDialog } from './confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet'

const exitPlays = (): void => {
  render(<style>{'[data-state=open] { animation-name: enter } [data-state=closed] { animation-name: exit }'}</style>)
}

const FileDialog = ({ file }: { file: string | null }): JSX.Element => (
  <Dialog open={file !== null}>
    <DialogContent>
      <DialogTitle>{file}</DialogTitle>
      <DialogDescription>dialog</DialogDescription>
    </DialogContent>
  </Dialog>
)

const FileSheet = ({ file }: { file: string | null }): JSX.Element => (
  <Sheet open={file !== null}>
    <SheetContent>
      <SheetTitle>{file}</SheetTitle>
      <SheetDescription>sheet</SheetDescription>
    </SheetContent>
  </Sheet>
)

describe('what a window shows while it closes', () => {
  it.each([
    ['dialog', FileDialog],
    ['sheet', FileSheet],
  ])('a %s keeps what it was opened for, takes no more presses, and shows the next one', (_, Window) => {
    exitPlays()
    const { rerender } = render(<Window file="plan.pdf" />)
    rerender(<Window file={null} />)
    const closing = screen.getByText('plan.pdf').closest('[data-state=closed]')
    expect(closing?.hasAttribute('inert')).toBe(true)

    rerender(<Window file="section.pdf" />)
    expect(screen.getByText('section.pdf').closest('[inert]')).toBeNull()
    expect(screen.queryByText('plan.pdf')).toBeNull()
  })

  it('a question keeps the name of what it asked about', () => {
    exitPlays()
    const ask = (name: string | null): JSX.Element => (
      <ConfirmDialog open={name !== null} onOpenChange={vi.fn()} title={`Delete ${name}?`} confirmLabel="Delete" cancelLabel="Cancel" onConfirm={vi.fn()} />
    )
    const { rerender } = render(ask('plan.pdf'))
    fireEvent.click(screen.getByText('Delete'))
    rerender(ask(null))
    expect(screen.getByText('Delete plan.pdf?')).toBeTruthy()
    expect(screen.queryByText('Delete null?')).toBeNull()
  })

  it('a question asked inside a window closes with it and takes no more presses', async () => {
    exitPlays()
    const Share = (): JSX.Element => {
      const [open, setOpen] = useState(true)
      const [asking, setAsking] = useState(true)
      const confirmed = async (): Promise<void> => {
        setOpen(false)
        setAsking(false)
      }
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Share</DialogTitle>
            <DialogDescription>who has access</DialogDescription>
            <ConfirmDialog open={asking} onOpenChange={setAsking} title="Leave this chat?" confirmLabel="Leave" cancelLabel="Stay" onConfirm={confirmed} />
          </DialogContent>
        </Dialog>
      )
    }
    render(<Share />)
    await act(async () => void fireEvent.click(screen.getByText('Leave')))
    const question = screen.getByText('Leave this chat?').closest('[data-slot=dialog-content]')
    expect(question).toHaveAttribute('data-state', 'closed')
    expect(question).toHaveAttribute('inert')
  })
})
