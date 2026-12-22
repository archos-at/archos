import { render, screen } from '@/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { ConnectionPresence } from '@/shared/hooks/use-connection-presence'
import { ConnectionBand } from './connection-band'

let presence: ConnectionPresence = 'connected'
const requestConnectionCheck = vi.fn()
vi.mock('@/shared/hooks/use-connection-presence', () => ({
  useConnectionPresence: () => presence,
  requestConnectionCheck: () => requestConnectionCheck(),
}))

describe('ConnectionBand', () => {
  it('takes no room while connected, and stays in the tree so the change is announced', () => {
    presence = 'connected'
    const { container } = render(<ConnectionBand appearance="line" />)

    const band = container.querySelector('[data-slot="connection-band"]')
    expect(band).toHaveClass('sr-only')
    expect(band).not.toHaveClass('h-6')
  })

  it('offers to try again while reconnecting, and not while offline', async () => {
    presence = 'reconnecting'
    const { rerender } = render(<ConnectionBand appearance="rail" />)
    screen.getByRole('button', { name: 'Try again' }).click()
    expect(requestConnectionCheck).toHaveBeenCalledTimes(1)

    presence = 'offline'
    rerender(<ConnectionBand appearance="rail" />)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
