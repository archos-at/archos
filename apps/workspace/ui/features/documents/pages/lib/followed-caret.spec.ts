import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followCaret } from './followed-caret'
import { closeEditedPages, pastingPage, picture, type PastingPage } from './pasting.fixtures'

let grow = (): void => undefined
let page: PastingPage
let scrolled = 0
const standAt = (bottom: number): void => void vi.spyOn(page.editor.view, 'coordsAtPos').mockReturnValue({ top: bottom - 20, bottom, left: 0, right: 0 })

beforeEach(() => {
  vi.stubGlobal('innerHeight', 600)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(tell: () => void) {
        grow = tell
      }
      observe(): void {}
      disconnect(): void {
        grow = () => undefined
      }
    }
  )
  page = pastingPage('Eins\n\nZwei')
  page.editor.view.focus()
  scrolled = 0
  page.editor.on('transaction', ({ transaction }) => void (transaction.scrolledIntoView && (scrolled += 1)))
})
afterEach(() => {
  closeEditedPages()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the caret beside something that takes its room later', () => {
  it('stays in sight each time the page grows, until the person does something', () => {
    standAt(300)
    followCaret(page.editor.view)
    grow()
    grow()
    expect(scrolled).toBe(2)
    window.dispatchEvent(new Event('pointerdown'))
    grow()
    expect(scrolled).toBe(2)
  })

  it('stays in sight while a picture brought to it comes in', async () => {
    standAt(300)
    page.caretAt('Eins', 'end')
    page.paste({ files: [picture('a.png')] })
    await page.uploads[0]?.arrive()
    scrolled = 0
    grow()
    expect(scrolled).toBe(1)
  })

  it('is left where it is when nobody sees it', () => {
    standAt(1400)
    followCaret(page.editor.view)
    grow()
    expect(scrolled).toBe(0)
  })
})
