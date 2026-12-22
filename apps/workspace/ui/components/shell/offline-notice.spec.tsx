import { afterEach, expect, it, vi } from 'vitest'
import { act, render, screen } from '@/test-utils'
import { OfflineNotice } from './offline-notice'

function connection(online: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'))
  })
}

afterEach(() => vi.restoreAllMocks())

it('announces a lost connection in a region that stood there before, and goes when it returns', () => {
  render(<OfflineNotice />)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  connection(false)
  expect(screen.getByRole('status')).toHaveTextContent(/No connection|Keine Verbindung/)
  connection(true)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})
