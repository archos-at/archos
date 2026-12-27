import type { ReactNode } from 'react'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import RouteError from './error'

const capturePosthogException = vi.fn()
vi.mock('@/lib/analytics/posthog', () => ({
  capturePosthogException: (...args: unknown[]) => capturePosthogException(...args),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

describe('RouteError', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  test('"Try again" asks the server again, which resetting the boundary alone does not', async () => {
    const retry = vi.fn()
    render(<RouteError error={new Error('connection terminated')} retry={retry} />)

    expect(screen.getByText(/something went wrong/i)).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(retry).toHaveBeenCalledTimes(1)
  })

  describe('error tracking', () => {
    test('a server-thrown error (it has a digest) was reported by onRequestError and is not reported twice', () => {
      const serverError = Object.assign(new Error('An error occurred in the Server Components render.'), {
        digest: '1234',
      })
      render(<RouteError error={serverError} retry={vi.fn()} />)

      expect(capturePosthogException).not.toHaveBeenCalled()
    })
  })
})
