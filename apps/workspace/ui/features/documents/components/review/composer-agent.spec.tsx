import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { Composer } from './composer'

describe('the reply field’s word for the agent', () => {
  it('writes the agent’s @ word into the reply when pressed, and reads as pressed while it is in', async () => {
    render(<Composer placeholder="Reply" submitLabel="Send" onSubmit={vi.fn(async () => {})} testId="thread-reply" mentionAgent />)

    const press = screen.getByTestId('thread-reply-mention')
    expect(press).toHaveTextContent(/^@\S+$/)
    expect(press).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(press)
    expect(press).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('thread-reply')).toHaveValue(`${press.textContent} `)
  })
})
