import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepSheetInView } from './sheet-in-view'

const ABOVE_KEYBOARD = 448
const WHOLE = 784
const END = 1_209

let resized: () => void
let height: number
let view: HTMLElement
let sheet: HTMLElement

const becomes = (next: number): void => {
  height = next
  resized()
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    run()
    return 0
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resized = run
      }
      observe(): void {}
      disconnect(): void {}
    }
  )
  height = ABOVE_KEYBOARD
  view = document.body.appendChild(document.createElement('div'))
  Object.defineProperties(view, { clientHeight: { get: () => height }, scrollHeight: { get: () => END } })
  sheet = view.appendChild(document.createElement('div'))
  sheet.dataset.presentation = 'sheet'
  sheet.dataset.open = ''
})

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('a sheet on a phone', () => {
  it('is brought back when the keyboard goes and the view grows under it', () => {
    keepSheetInView(sheet)
    becomes(WHOLE)
    expect(view.scrollTop).toBe(END)
  })

  it('stays where it is when the keyboard comes', () => {
    height = WHOLE
    keepSheetInView(sheet)
    becomes(ABOVE_KEYBOARD)
    expect(view.scrollTop).toBe(0)
  })

  it('is not brought back once it is closing', () => {
    keepSheetInView(sheet)
    delete sheet.dataset.open
    becomes(WHOLE)
    expect(view.scrollTop).toBe(0)
  })

  it('leaves a menu beside its button alone', () => {
    sheet.dataset.presentation = 'popover'
    keepSheetInView(sheet)
    becomes(WHOLE)
    expect(view.scrollTop).toBe(0)
  })
})
