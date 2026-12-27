import { expect, it, vi } from 'vitest'

it('a wheel event carries the modifier keys and the pointer, as in a browser', () => {
  const event = new WheelEvent('wheel', { ctrlKey: true, clientX: 120, deltaY: -4 })

  expect(event).toBeInstanceOf(MouseEvent)
  expect(event).toMatchObject({ ctrlKey: true, metaKey: false, clientX: 120, deltaY: -4, deltaMode: 0 })
})

it('an abort the runtime raises is a DOMException of the page', () => {
  expect(() => AbortSignal.abort().throwIfAborted()).toThrow(DOMException)
  expect(() => document.querySelector('::::')).toThrow(DOMException)
})

it('a URL and a Buffer are instances of the page’s classes', () => {
  expect(new URL('file:///a')).toBeInstanceOf(URL)
  expect(Buffer.from('a')).toBeInstanceOf(Uint8Array)
})

it('max-age=0 deletes a cookie at once, as in a browser, under a frozen fake clock too', () => {
  document.cookie = 'kept=1; path=/; max-age=60'
  document.cookie = 'gone=1; path=/'
  document.cookie = 'gone=; path=/; max-age=0'
  expect(document.cookie).toBe('kept=1')

  vi.useFakeTimers()
  document.cookie = 'frozen=1; path=/'
  document.cookie = 'frozen=; path=/; max-age=0'
  document.cookie = 'kept=; path=/; max-age=0'
  expect(document.cookie).toBe('')
  vi.useRealTimers()
})
