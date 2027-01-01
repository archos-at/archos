import { expect, it } from 'vitest'
import { holdsDecisionAtFoot } from './chat-area-helpers'

const placed = (element: HTMLElement, top: number, bottom: number): void => {
  element.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) })
}

it('keeps the way to the latest message off the buttons of a decision only while they stand there', () => {
  const thread = document.createElement('div')
  thread.style.setProperty('--composer-h', '100px')
  const decision = thread.appendChild(document.createElement('div'))
  placed(thread, 0, 800)
  document.body.append(thread)
  placed(decision, 620, 690)
  expect(holdsDecisionAtFoot(thread)).toBe(false)
  decision.dataset.pinned = ''
  expect(holdsDecisionAtFoot(thread)).toBe(true)
  placed(decision, 300, 370)
  expect(holdsDecisionAtFoot(thread)).toBe(false)
  placed(decision, 900, 970)
  expect(holdsDecisionAtFoot(thread)).toBe(false)
  thread.remove()
})
