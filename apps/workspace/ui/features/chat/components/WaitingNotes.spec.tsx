import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { WaitingNote } from '../lib/steer-notes'
import { WaitingNotes } from './WaitingNotes'

const note: WaitingNote = { id: 'a', text: 'Klasse 4', state: 'before-next-step' }

test('a waiting note is asked back by its own button, once', async () => {
  const onWithdraw = vi.fn()
  const { rerender } = render(<WaitingNotes notes={[note, { ...note, id: 'b', text: 'die Treppe' }]} onWithdraw={onWithdraw} />)
  await userEvent.click(screen.getByRole('button', { name: 'Back to the message box: die Treppe' }))
  expect(onWithdraw).toHaveBeenCalledExactlyOnceWith('b')

  rerender(<WaitingNotes notes={[{ ...note, withdrawing: true }]} onWithdraw={onWithdraw} />)
  expect(screen.getByRole('button', { name: 'Back to the message box: Klasse 4' })).toBeDisabled()
})

test('offers nothing where a note cannot be given back', () => {
  render(<WaitingNotes notes={[note]} />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
