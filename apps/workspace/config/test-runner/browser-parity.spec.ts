import { expect, it } from 'vitest'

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
