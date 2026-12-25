import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ContentTransform, sizeKept } from './content-transform'

interface Move {
  cancel: () => void
  pause: () => void
  onfinish: (() => void) | null
}

const AWAY = { x: 40, y: 10, scale: 2 }

describe('ContentTransform', () => {
  let node: HTMLElement
  let moves: Move[]
  let stack: ContentTransform

  beforeEach(() => {
    moves = []
    node = document.createElement('div')
    node.animate = vi.fn(() => {
      const move: Move = { cancel: vi.fn(), pause: vi.fn(), onfinish: null }
      moves.push(move)
      return move as unknown as Animation
    })
    stack = new ContentTransform()
    stack.attach(node)
  })
  afterEach(() => stack.attach(null))

  it('says on the sheet that it travels, and only until it has arrived', () => {
    stack.settle(AWAY, { animate: true, travels: true })
    expect(node.dataset.sheetMoving).toBe('')
    moves[0]!.onfinish?.()
    expect(node.dataset.sheetMoving).toBeUndefined()
  })

  it('says nothing of the kind when a zoom merely settles', () => {
    stack.settle(AWAY, { animate: true })
    expect(node.dataset.sheetMoving).toBeUndefined()
  })

  it('leaves no trace of a travel another one takes over from', () => {
    stack.settle(AWAY, { animate: true, travels: true })
    stack.clear()
    expect(node.dataset.sheetMoving).toBeUndefined()
    expect(moves[0]!.cancel).toHaveBeenCalled()
  })
})

describe('sizeKept', () => {
  it('undoes the scale of the sheet at every step, down to none', () => {
    const steps = sizeKept(2)
    expect(steps[0]).toEqual({ scale: '0.5' })
    expect(steps.at(-1)).toEqual({ scale: '1' })
  })
})
