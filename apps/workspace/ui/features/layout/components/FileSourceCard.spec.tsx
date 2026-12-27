import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { FileSourceCard } from './FileSourceCard'

const mockUseIsCurrentSessionBusy = vi.fn(() => false)
vi.mock('@/features/chat', () => ({
  useIsCurrentSessionBusy: () => mockUseIsCurrentSessionBusy(),
}))

describe('FileSourceCard', () => {
  const defaultProps = {
    id: 'file-1',
    title: 'document.pdf',
    uploadedAt: new Date('2024-01-15T14:30:00'),
    status: 'available' as const,
    onDelete: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseIsCurrentSessionBusy.mockReturnValue(false)
  })

  test('a cancelled upload says so, with no spinner, and can be dismissed', async () => {
    const onDelete = vi.fn()
    mockUseIsCurrentSessionBusy.mockReturnValue(true)
    render(<FileSourceCard {...defaultProps} status="canceled" onDelete={onDelete} />)

    expect(screen.getByText('Canceled')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText('Uploading...')).not.toBeInTheDocument()

    const dismiss = screen.getByRole('button', { name: 'Dismiss document.pdf' })
    expect(dismiss).toBeEnabled()
    await userEvent.click(dismiss)
    expect(onDelete).toHaveBeenCalledWith('file-1')
  })

  test('says a read failure in words from the reason the file service gave', () => {
    render(<FileSourceCard {...defaultProps} status="error" errorMessage="encrypted" failedWhileReading />)

    expect(screen.getByTestId('file-source-card-failure')).toHaveTextContent(/protected by a password/)
    expect(screen.queryByText('encrypted')).not.toBeInTheDocument()
  })

  test('does not render an open affordance while the file is still ingesting', () => {
    const onOpen = vi.fn()

    render(<FileSourceCard {...defaultProps} status="ingesting" onOpen={onOpen} />)

    expect(
      screen.queryByRole('button', { name: /open preview: document.pdf/i })
    ).not.toBeInTheDocument()
  })

  test('renders MB file size correctly', () => {
    render(<FileSourceCard {...defaultProps} fileSize={5_200_000} />)

    expect(screen.getByText('5.2 MB')).toBeInTheDocument()
  })
})

describe('FileSourceCard - Busy Session State', () => {
  const defaultProps = {
    id: 'file-1',
    title: 'document.pdf',
    uploadedAt: new Date('2024-01-15T14:30:00'),
    status: 'available' as const,
    onDelete: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('disables delete button when session is busy', () => {
    mockUseIsCurrentSessionBusy.mockReturnValue(true)

    render(<FileSourceCard {...defaultProps} />)

    const deleteButton = screen.getByRole('button', { name: /delete document.pdf/i })
    expect(deleteButton).toBeDisabled()
  })
})
