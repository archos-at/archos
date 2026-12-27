import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCardInView } from './use-card-in-view'

const watched = new Map<Element, () => void>()
const brought: Element[] = []
const heights = { view: 600, card: 345 }

beforeEach(() => {
  Object.assign(heights, { view: 600, card: 345 })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly tell: () => void) {}
      observe = (element: Element): void => void watched.set(element, this.tell)
      disconnect = (): void => watched.clear()
    }
  )
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    brought.push(this)
  }
})
afterEach(() => {
  document.body.replaceChildren()
  brought.length = 0
  vi.unstubAllGlobals()
})

function open() {
  document.body.innerHTML = '<div data-view style="overflow-y: auto"><div data-card><p>Bitte prüfen</p><div data-composer><textarea></textarea><button>Senden</button></div></div></div>'
  const find = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector) as HTMLElement
  const [view, card, composer, field] = ['[data-view]', '[data-card]', '[data-composer]', 'textarea'].map(find) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement]
  Object.defineProperty(view, 'clientHeight', { get: () => heights.view })
  Object.defineProperty(card, 'offsetHeight', { get: () => heights.card })
  renderHook(() => useCardInView({ current: card }, { opened: 'one', timesSought: 0, isPlaced: true }))
  brought.length = 0
  const change = (next: Partial<typeof heights>, element: HTMLElement): void => {
    Object.assign(heights, next)
    watched.get(element)?.()
  }
  return { view, card, composer, field, change }
}

describe('the open card while the keyboard is up', () => {
  it('keeps the answer and the button that sends it in the part of the view that is left', () => {
    const { view, composer, field, change } = open()
    field.focus()
    change({ view: 264 }, view)
    expect(brought).toEqual([composer])
  })

  it('keeps them there while the answer gets longer', () => {
    const { view, card, composer, field, change } = open()
    field.focus()
    change({ view: 264 }, view)
    change({ card: 385 }, card)
    expect(brought).toEqual([composer, composer])
  })

  it('stays where it is when the keyboard came for something else', () => {
    const { view, change } = open()
    change({ view: 264 }, view)
    expect(brought).toEqual([])
  })
})
