import { act, fireEvent, render, screen } from '@/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { ConnectionPresence } from '@/shared/hooks/use-connection-presence'
import { endSignInWait } from '@/shared/session/sign-in-wait'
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

it.each(['band', 'line', 'rail'] as const)('keeps saying in the %s that the person is signed out after they postponed, with the way back in', (appearance) => {
  presence = 'connected'
  endSignInWait('postponed')
  const { unmount } = render(<ConnectionBand appearance={appearance} />)
  expect(screen.getByRole('status', { name: 'You are signed out' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('target', '_blank')
  act(() => endSignInWait('signed-in'))
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
  unmount()
})

it('says in the narrow band what stays usable without a connection, and in the rail only that there is none', () => {
  presence = 'offline'
  const { unmount } = render(<ConnectionBand appearance="band" />)
  expect(screen.getByRole('status')).toHaveTextContent('No connection. What is open stays.')
  unmount()
  render(<ConnectionBand appearance="rail" />)
  expect(screen.getByRole('status')).not.toHaveTextContent('What is open stays')
})

it('signs in where it is inside the CAD program, which has no second tab', () => {
  presence = 'connected'
  endSignInWait('postponed')
  vi.stubGlobal('CadHost', {})
  const { unmount } = render(<ConnectionBand appearance="band" />)
  const link = screen.getByRole('link', { name: 'Sign in' })
  expect(link).not.toHaveAttribute('target')
  expect(link.getAttribute('href')).toContain('/api/auth/signin?returnPathname=')
  window.history.replaceState(null, '', '/app/files?q=moved-on')
  link.addEventListener('click', (event) => event.preventDefault())
  fireEvent.click(link)
  expect(link).toHaveAttribute('href', `/api/auth/signin?returnPathname=${encodeURIComponent('/app/files?q=moved-on')}`)
  window.history.replaceState(null, '', '/')
  act(() => endSignInWait('signed-in'))
  unmount()
  vi.unstubAllGlobals()
})
