import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ConnectionPresenceIndicator } from './connection-presence-indicator'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ConnectionPresenceIndicator', () => {
  it('renders the connected state as a quiet success dot with no pulse', () => {
    const { container } = render(<ConnectionPresenceIndicator presence="connected" />)

    const region = screen.getByRole('status')
    expect(region).toHaveAttribute('data-presence', 'connected')
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(container.querySelector('.bg-success')).toBeTruthy()
    expect(container.querySelector('.animate-ping')).toBeNull()
  })

  it('hides the label in compact mode but preserves the accessible name', () => {
    render(<ConnectionPresenceIndicator presence="offline" compact />)

    const region = screen.getByRole('status')
    expect(region).toHaveAttribute('aria-label', 'No connection')
    expect(screen.queryByText('No connection')).toBeNull()
  })
})
