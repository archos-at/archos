import { act, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { LoadError } from './load-error'

describe('LoadError', () => {
  test('busy is not disabled: a running retry keeps focus and swallows a second press', async () => {
    const onRetry = vi.fn()
    render(<LoadError onRetry={onRetry} retrying />)
    const button = screen.getByRole('button', { name: 'Try again' })
    expect(button).not.toBeDisabled()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    button.focus()
    await userEvent.click(button)
    expect(onRetry).not.toHaveBeenCalled()
    expect(button).toHaveFocus()
  })

  test('stays busy while a returned promise is in flight, and frees itself when it settles', async () => {
    let settle: () => void = () => {}
    const onRetry = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve
        }),
    )
    render(<LoadError onRetry={onRetry} />)
    const button = screen.getByRole('button', { name: 'Try again' })
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(button)
    expect(onRetry).toHaveBeenCalledTimes(1)

    await act(async () => settle())
    expect(button).not.toHaveAttribute('aria-busy')
  })

  test('a failed retry also ends the busy state', async () => {
    let fail: () => void = () => {}
    render(
      <LoadError
        onRetry={() =>
          new Promise<void>((_, reject) => {
            fail = () => reject(new Error('down'))
          })
        }
      />,
    )
    const button = screen.getByRole('button', { name: 'Try again' })
    await userEvent.click(button)
    await act(async () => fail())
    expect(button).not.toHaveAttribute('aria-busy')
  })

  test('retries without submitting a form it stands in', async () => {
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault())
    const retry = vi.fn()
    render(
      <form onSubmit={submit}>
        <LoadError title="Could not load" onRetry={retry} />
      </form>
    )
    await userEvent.click(screen.getByTestId('load-error-retry'))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(submit).not.toHaveBeenCalled()
  })
})
