import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { pageExtensions } from './page-extensions'
import { followLink } from './page-links'
import { pageContent, readPageSource } from './page-source'

let editor: Editor
let followed: boolean
const openDocument = vi.fn()
const openTab = vi.fn(() => null)

const open = (markdown: string): void => {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    content: pageContent(readPageSource(markdown)),
    extensions: pageExtensions({ placeholder: () => '', taskLabel: (text) => text, openBlockMenu: () => false }),
    editorProps: {
      handleDOMEvents: {
        click: (view, event) => {
          followed = followLink(view, event, openDocument)
          event.preventDefault()
          return followed
        },
      },
    },
  })
}

function click(selector: string, how: MouseEventInit = {}): boolean {
  editor.view.dom.querySelector(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...how }))
  return followed
}

describe('a click on a link in the text of a page', () => {
  beforeEach(() => {
    openDocument.mockClear()
    openTab.mockClear()
    vi.spyOn(window, 'open').mockImplementation(openTab)
  })
  afterEach(() => {
    editor.destroy()
    vi.restoreAllMocks()
  })

  it('opens a source on the web in a tab of its own', () => {
    open('[Bauordnung, § 87](https://example.org/bauordnung)')
    expect(click('a')).toBe(true)
    expect(openTab).toHaveBeenCalledWith('https://example.org/bauordnung', '_blank', 'noopener,noreferrer')
  })

  it('stays in the app for a link into it', () => {
    open('[Antwort im Chat](/app/chat?session=c1)')
    expect(click('a')).toBe(true)
    expect(openDocument).toHaveBeenCalledWith('/app/chat?session=c1')
    expect(openTab).not.toHaveBeenCalled()
  })

  it('leaves the browser its own ways to open a link, and the text its clicks', () => {
    open('Text und [Bauordnung](https://example.org/bauordnung)')
    expect(click('a', { metaKey: true })).toBe(false)
    expect(click('p')).toBe(false)
    expect(openTab).not.toHaveBeenCalled()
  })

  it('waits for a second click of the mouse, which selects the word and opens nothing', async () => {
    vi.useFakeTimers()
    open('[Bauordnung](https://example.org/bauordnung)')
    expect(click('a', { detail: 1 })).toBe(true)
    expect(openTab).not.toHaveBeenCalled()
    click('a', { detail: 2 })
    vi.advanceTimersByTime(1000)
    expect(openTab).not.toHaveBeenCalled()
    click('a', { detail: 1 })
    vi.advanceTimersByTime(1000)
    expect(openTab).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('keeps the browser from following the second click on a page that is only read', () => {
    open('[Bauordnung](https://example.org/bauordnung)')
    editor.setEditable(false)
    expect(click('a', { detail: 2 })).toBe(true)
    expect(openTab).not.toHaveBeenCalled()
  })

  it('leaves a click alone that marked words', () => {
    open('[Bauordnung](https://example.org/bauordnung)')
    editor.commands.setTextSelection({ from: 2, to: 6 })
    expect(click('a')).toBe(false)
    expect(openTab).not.toHaveBeenCalled()
  })
})
