import { render, screen } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import GlobalError from './global-error'

const capturePosthogException = vi.fn()
vi.mock('@/lib/analytics/posthog', () => ({
  capturePosthogException: (...args: unknown[]) => capturePosthogException(...args),
}))

describe('GlobalError', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    document.cookie = 'locale=; expires=Thu, 01 Jan 1970 00:00:00 GMT'
  })

  test("speaks the visitor's language from the locale cookie, since no provider exists to ask", () => {
    document.cookie = 'locale=de'
    render(<GlobalError error={new Error('layout crashed')} retry={vi.fn()} />)

    expect(screen.queryByText(/something went wrong/i)).toBeNull()
    expect(screen.getByRole('button', { name: /erneut|nochmal/i })).toBeDefined()
  })

  test('shows a server error\'s reference and puts it, with the address, into the report mail', () => {
    const serverError = Object.assign(new Error('An error occurred in the Server Components render.'), {
      digest: '3812047752',
    })
    render(<GlobalError error={serverError} retry={vi.fn()} />)

    expect(screen.getByText('Reference: 3812047752')).toBeDefined()
    const href = screen.getByRole('link', { name: /report the error/i }).getAttribute('href') ?? ''
    expect(href.startsWith('mailto:')).toBe(true)
    const body = decodeURIComponent(new URL(href).searchParams.get('body') ?? '')
    expect(body).toContain('Reference: 3812047752')
    expect(body).toContain(`Address: ${window.location.href}`)
    expect(body).not.toContain('Server Components')
  })

  test('does not re-report an error the server already reported (it has a digest)', () => {
    const serverError = Object.assign(new Error('An error occurred in the Server Components render.'), {
      digest: '1234',
    })
    render(<GlobalError error={serverError} retry={vi.fn()} />)

    expect(capturePosthogException).not.toHaveBeenCalled()
  })
})
