import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { SteerNotes } from './SteerNotes'

test('says once under notes read one after the other that they were added while the answer ran', () => {
  render(<SteerNotes notes={[{ id: 'a', text: 'die Treppe', read: true }, { id: 'b', text: 'das Podest', read: true }]} />)
  expect(screen.getByText('die Treppe')).toBeInTheDocument()
  expect(screen.getAllByText('Added while the answer was running')).toHaveLength(1)
})

test('a note nobody read can be put back into the message box by the one who wrote it', async () => {
  const onTake = vi.fn()
  const notes = [{ id: 'a', text: 'die Treppe', read: false }]
  const { rerender } = render(<SteerNotes notes={notes} onTake={onTake} />)
  await userEvent.click(screen.getByRole('button', { name: 'Put in the message box' }))
  expect(onTake).toHaveBeenCalledWith('die Treppe')
  rerender(<SteerNotes notes={notes} />)
  expect(screen.queryByRole('button')).toBeNull()
})
