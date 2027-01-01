import { afterEach, expect, it } from 'vitest'
import { liesOverControl } from './chat-area-helpers'

afterEach(() => {
  Reflect.deleteProperty(document, 'elementsFromPoint')
  document.body.replaceChildren()
})

it('knows when the way to the latest message lies over something to press in the thread, and only there', () => {
  const thread = document.body.appendChild(document.createElement('div'))
  const text = thread.appendChild(document.createElement('p'))
  const vote = thread.appendChild(document.createElement('button')).appendChild(document.createElement('span'))
  const decision = thread.appendChild(document.createElement('div'))
  decision.dataset.pinned = ''
  const arrow = document.body.appendChild(document.createElement('button'))
  arrow.getBoundingClientRect = () => new DOMRect(300, 500, 36, 36)
  const over = (...elements: Element[]): boolean => {
    Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [arrow, ...elements] })
    return liesOverControl(arrow, thread)
  }
  expect(over(text)).toBe(false)
  expect(over(vote)).toBe(true)
  expect(over(decision)).toBe(true)
  expect(liesOverControl(null, thread)).toBe(false)
})
