import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'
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

  test('says a read failure in words and keeps the stored text behind Details', async () => {
    const user = userEvent.setup()
    const raw = 'No content extracted (file may be password-protected, corrupted, or empty)'
    render(<FileSourceCard {...defaultProps} status="error" errorMessage={raw} failedWhileReading />)

    expect(screen.getByText(/No text was found in this file/)).toBeInTheDocument()
    expect(screen.queryByText(raw)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByTestId('file-source-card-failure-raw')).toHaveTextContent(raw)
  })

  test('does not render an open affordance while the file is still ingesting', () => {
    const onOpen = vi.fn()

    render(<FileSourceCard {...defaultProps} status="ingesting" onOpen={onOpen} />)

    expect(
      screen.queryByRole('button', { name: /open preview: document.pdf/i })
    ).not.toBeInTheDocument()
  })

  test('renders formatted file size when provided', () => {
    render(<FileSourceCard {...defaultProps} fileSize={2048} />)

    expect(screen.getByText('2 kB')).toBeInTheDocument()
  })

  test('renders MB file size correctly', () => {
    render(<FileSourceCard {...defaultProps} fileSize={5_200_000} />)

    expect(screen.getByText('5.2 MB')).toBeInTheDocument()
  })
})

describe('FileSourceCard - Expiration Display', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-02-12T12:00:00Z'))
    mockUseIsCurrentSessionBusy.mockReturnValue(false)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const baseProps = {
    id: 'file-1',
    title: 'document.pdf',
    status: 'available' as const,
    onDelete: vi.fn(),
  }

  test('shows "Expires in H:MM" when file has not yet expired', () => {
    render(
      <FileSourceCard
        {...baseProps}
        uploadedAt="2025-02-12T10:00:00Z"
        expirationIntervalHours={12}
      />
    )

    expect(screen.getByText('Expires in 600 min')).toBeInTheDocument()
  })

  test('shows "Deletion Pending - Reupload" when file has expired', () => {
    render(
      <FileSourceCard
        {...baseProps}
        uploadedAt="2025-02-11T12:00:00Z"
        expirationIntervalHours={12}
      />
    )

    expect(screen.getByText('Deletion Pending - Reupload')).toBeInTheDocument()
  })

  test('does not show expiry when expirationIntervalHours is 0', () => {
    render(
      <FileSourceCard
        {...baseProps}
        uploadedAt="2025-02-12T10:00:00Z"
        expirationIntervalHours={0}
      />
    )

    expect(screen.queryByText(/expires in/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/deletion pending/i)).not.toBeInTheDocument()
  })

  test('does not show expiry when status is uploading', () => {
    render(
      <FileSourceCard
        {...baseProps}
        uploadedAt="2025-02-12T10:00:00Z"
        status="uploading"
        expirationIntervalHours={12}
      />
    )

    expect(screen.queryByText(/expires in/i)).not.toBeInTheDocument()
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

  test('enables delete button when session is not busy', () => {
    mockUseIsCurrentSessionBusy.mockReturnValue(false)

    render(<FileSourceCard {...defaultProps} />)

    const deleteButton = screen.getByRole('button', { name: /delete document.pdf/i })
    expect(deleteButton).not.toBeDisabled()
  })
})
