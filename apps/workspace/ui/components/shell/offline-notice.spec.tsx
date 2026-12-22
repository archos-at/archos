import { afterEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@/test-utils'
import Link from 'next/link'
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

it('holds a link to another page while the connection is gone, and lets it go when it is back', () => {
  render(
    <>
      <OfflineNotice />
      <Link href="/app/archive">Archive</Link>
      <Link href="#sources">Sources</Link>
    </>
  )
  const follows = (name: string): boolean => {
    let followed = true
    const last = (event: Event): void => {
      followed = !event.defaultPrevented
      event.preventDefault()
    }
    document.addEventListener('click', last, { capture: true, once: true })
    fireEvent.click(screen.getByRole('link', { name }))
    return followed
  }
  connection(false)
  expect(follows('Archive')).toBe(false)
  expect(follows('Sources')).toBe(true)
  connection(true)
  expect(follows('Archive')).toBe(true)
})
