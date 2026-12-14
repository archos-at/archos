import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ErrorBanner } from './ErrorBanner'

vi.mock('../lib/error-registry', () => ({
  getErrorMeta: (code: string) => {
    const registry: Record<
      string,
      { title: string; defaultMessage: string; status: 'error' | 'warning' | 'info'; retryable?: boolean }
    > = {
      'agent.zdr_refused': {
        title: 'Model not available under zero data retention',
        defaultMessage: 'An organization admin must choose a ZDR model.',
        status: 'error',
        retryable: false,
      },
      'connection.failed': {
        title: 'Connection Failed',
        defaultMessage: 'Unable to connect to the server. Please check your network connection.',
        status: 'error',
      },
      'agent.response_interrupted': {
        title: 'Response Interrupted',
        defaultMessage: 'Your previous request was not completed.',
        status: 'warning',
      },
    }
    return registry[code] || {
      title: 'Error',
      defaultMessage: 'An error occurred',
      status: 'error',
    }
  },
}))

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

describe('ErrorBanner — support reference', () => {
  const REQUEST_ID = '3f2a1b4c-9d8e-4f70-bc21-0a5d6e7f8091'

  test('copies the WHOLE id, not the eight characters it shows', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    render(<ErrorBanner code="connection.failed" requestId={REQUEST_ID} />)

    await user.click(screen.getByLabelText(`Copy reference ${REQUEST_ID}`))

    expect(writeText).toHaveBeenCalledWith(REQUEST_ID)
  })

  test('a refused clipboard leaves the id readable rather than throwing', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    })
    render(<ErrorBanner code="connection.failed" requestId={REQUEST_ID} />)

    await user.click(screen.getByLabelText(`Copy reference ${REQUEST_ID}`))

    expect(screen.getByTestId('error-request-id')).toHaveTextContent('3f2a1b4c')
  })
})
