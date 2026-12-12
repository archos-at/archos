import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { Composer } from './composer'

describe('the reply field’s word for the agent', () => {
  it('is the @ word it writes, read as a choice: „+“ to add the agent, a tick in the picked grey while it is in', async () => {
    render(<Composer placeholder="Reply" submitLabel="Send" onSubmit={vi.fn(async () => {})} testId="thread-reply" mentionAgent />)

    const press = screen.getByTestId('thread-reply-mention')
    expect(press).toHaveTextContent(/^@\S+$/)
    expect(press.querySelector('svg.lucide-plus')).not.toBeNull()
    expect(press).toHaveAttribute('aria-pressed', 'false')
    expect(press).not.toHaveClass('bg-selected')

    await userEvent.click(press)
    expect(press).toHaveAttribute('aria-pressed', 'true')
    expect(press.querySelector('svg.lucide-check')).not.toBeNull()
    expect(press).toHaveClass('bg-selected')
    expect(press).not.toHaveClass('bg-accent')
    expect(screen.getByTestId('thread-reply')).toHaveValue(`${press.textContent} `)
  })
})
