import { expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { Stepper } from './stepper'

test('the one line a phone shows says which step it names', () => {
  const steps = [{ key: 'what', label: 'What' }, { key: 'when', label: 'When' }]
  render(<Stepper steps={steps} current={1} furthest={1} onSelect={vi.fn()} label="Steps" progressLabel="Step 2 of 2" />)
  expect(screen.getByText('Step 2 of 2 · When')).toBeInTheDocument()
})
