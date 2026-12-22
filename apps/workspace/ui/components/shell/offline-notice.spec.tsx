import { expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const offline = vi.hoisted(() => ({ value: false }))
vi.mock('next/offline', () => ({ useOffline: () => offline.value }))

import { OfflineNotice } from './offline-notice'

it('announces a lost connection in a region that stood there before, and goes when it returns', () => {
  const { rerender } = render(<OfflineNotice />)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  offline.value = true
  rerender(<OfflineNotice />)
  expect(screen.getByRole('status')).toHaveTextContent(/No connection|Keine Verbindung/)
  offline.value = false
  rerender(<OfflineNotice />)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})
