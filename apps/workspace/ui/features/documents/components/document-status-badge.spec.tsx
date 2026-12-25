import { describe, expect, it, vi } from 'vitest'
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
    render(<DocumentStatusBadge status="pending" inFlight={{ stage: 'reading', findable: false }} />)
    expect(screen.getByText('Reading')).toBeInTheDocument()
  })

  it('says search finds the document already while its drawings are still being read', () => {
    render(<DocumentStatusBadge status="processing" inFlight={{ stage: 'reading', findable: true }} />)
    const badge = screen.getByText('Searchable').closest('[data-slot="badge"]')
    expect(badge).toHaveAttribute('title', 'Searchable · Can be searched and opened; drawings are still being read')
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

  it('never shows the wire word of an undeclared status', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      render(<DocumentStatusBadge status="quasi-ready" />)
      expect(screen.getByText('Unknown')).toBeInTheDocument()
      expect(screen.queryByText('quasi-ready')).toBeNull()
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})
