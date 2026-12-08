import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { DocumentStatusBadge } from './document-status'

describe('DocumentStatusBadge in flight', () => {
  it('says the document waits its turn while the service has it queued', () => {
    render(<DocumentStatusBadge status="pending" inFlight={{ stage: 'queued' }} />)
    expect(screen.getByText('Waiting')).toBeInTheDocument()
  })

  it('says what the service waits for and when it tries again', () => {
    render(
      <DocumentStatusBadge
        status="processing"
        inFlight={{ stage: 'waiting', waitingFor: 'provider_busy', retryAt: '2026-12-08T10:15:00Z' }}
      />
    )
    const badge = screen.getByText('Waiting · Reading service busy').closest('[data-slot="badge"]')
    expect(badge).toHaveAttribute('title', expect.stringContaining('Tries again at'))
  })

  it('says the document is being read while the service reads it', () => {
    render(<DocumentStatusBadge status="pending" inFlight={{ stage: 'reading' }} />)
    expect(screen.getByText('Reading')).toBeInTheDocument()
  })

  it('keeps the settled word once the document has settled', () => {
    render(<DocumentStatusBadge status="completed" inFlight={{ stage: 'queued' }} />)
    expect(screen.queryByText('Waiting')).toBeNull()
  })
})

describe('DocumentStatusBadge state', () => {
  it('says the file is uploading while the bytes arrive, not that it is being read', () => {
    render(<DocumentStatusBadge status="uploading" />)
    const badge = screen.getByText('Uploading').closest('[data-slot="badge"]')
    expect(badge).toHaveAttribute('data-variant', 'info')
  })

  it('keeps a failed read failed', () => {
    render(<DocumentStatusBadge status="failed" />)
    expect(screen.getByText('Failed').closest('[data-slot="badge"]')).toHaveAttribute('data-variant', 'destructive')
  })
})
