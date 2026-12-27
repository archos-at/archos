import { render, screen } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ErrorBanner } from './ErrorBanner'

describe('ErrorBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('offers no "try again" for an error resending cannot fix (ZDR refusal)', () => {
    render(<ErrorBanner code="agent.zdr_refused" onRetry={vi.fn()} />)
    expect(screen.getByText('Model not available under zero data retention')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /retry|erneut/i })).not.toBeInTheDocument()
  })

  test('still offers "try again" for a retryable error', () => {
    render(<ErrorBanner code="connection.failed" onRetry={vi.fn()} />)
    expect(screen.getByRole('button', { name: /retry|try again|erneut/i })).toBeInTheDocument()
  })

  describe('basic rendering', () => {
    test('renders custom message when provided', () => {
      render(
        <ErrorBanner
          code="connection.failed"
          message="Custom error message"
        />
      )

      expect(screen.getByText('Custom error message')).toBeInTheDocument()
      expect(screen.queryByText(/unable to connect to the server/i)).not.toBeInTheDocument()
    })
  })
})
