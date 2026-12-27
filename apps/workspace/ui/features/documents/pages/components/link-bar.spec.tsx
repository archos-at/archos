import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import { closeEditedPages, writePage } from '../lib/typing.fixtures'
import { LinkBar } from './link-bar'

vi.mock('@/features/search', () => ({ postSearch: vi.fn(async () => ({ sections: {} })), documentHitHref: () => '' }))

const page = { id: 'page', projectId: 'p1', links: [], linkedFrom: [], parent: null } as unknown as PageView
const TEXT = 'Siehe [die Bauordnung](https://example.org/bauordnung) dazu.'
const openDocument = vi.fn()
const writeText = vi.fn(async (_address: string) => undefined)

function open(isWriting = true) {
  const written = writePage(TEXT)
  const { view } = written.editor
  render(
    <I18nProvider initialLocale="de">
      <LinkBar editor={written.editor} page={page} isWriting={isWriting} openDocument={openDocument} />
    </I18nProvider>
  )
  const hover = async (selector: string): Promise<void> => {
    const over = view.dom.querySelector(selector)
    if (over) fireEvent.pointerOver(over, { pointerType: 'mouse', buttons: 0 })
    await act(async () => void vi.advanceTimersByTime(300))
  }
  const tap = async (): Promise<boolean> => {
    const link = view.dom.querySelector('a') as HTMLElement
    fireEvent.pointerDown(link, { pointerType: 'touch' })
    let isLeftToTheBrowser = false
    await act(async () => void (isLeftToTheBrowser = fireEvent.click(link)))
    return isLeftToTheBrowser
  }
  return { ...written, view, hover, tap }
}
const bar = (): HTMLElement | null => screen.queryByTestId('page-link-bar')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  cleanup()
  closeEditedPages()
})

describe('a link the mouse rests on', () => {
  it('shows where it goes until the mouse leaves both, and copies the address', async () => {
    const { hover, view } = open()
    expect(bar()).toBeNull()
    await hover('a')
    expect(screen.getByTestId('page-link-address').textContent).toBe('example.org/bauordnung')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Adresse kopieren' })))
    expect(writeText).toHaveBeenCalledWith('https://example.org/bauordnung')
    expect(screen.getByRole('button', { name: 'Adresse kopiert' })).toBeInTheDocument()
    fireEvent.pointerOver(document.querySelector('.ProseMirror p') as Element, { pointerType: 'mouse' })
    fireEvent.pointerEnter(bar() as HTMLElement)
    fireEvent(view.dom, new PointerEvent('pointerleave', { pointerType: 'mouse' }))
    fireEvent.pointerMove(bar() as HTMLElement)
    await act(async () => void vi.advanceTimersByTime(1000))
    expect(bar()).not.toBeNull()
    fireEvent.pointerLeave(bar() as HTMLElement)
    await act(async () => void vi.advanceTimersByTime(1000))
    expect(bar()).toBeNull()
  })

  it('is no link any more once it is removed, and undo gives it back', async () => {
    const { hover, written, undo } = open()
    await hover('a')
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Link entfernen' })))
    expect(written()).toBe('Siehe die Bauordnung dazu.')
    expect(bar()).toBeNull()
    act(undo)
    expect(written()).toBe(TEXT)
  })

  it('goes somewhere else, with all its words marked meanwhile and the caret behind them after', async () => {
    const { hover, written, view, caret } = open()
    await hover('a')
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Link ändern' })))
    vi.useRealTimers()
    const field = await screen.findByRole('combobox')
    expect(field).toHaveValue('https://example.org/bauordnung')
    expect(view.dom.querySelector('.page-selection')?.textContent).toBe('die Bauordnung')
    fireEvent.change(field, { target: { value: 'example.org/neu' } })
    await act(async () => void fireEvent.keyDown(field, { key: 'Enter' }))
    expect(written()).toBe('Siehe [die Bauordnung](https://example.org/neu) dazu.')
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull())
    expect(view.hasFocus()).toBe(true)
    expect(caret()).toBe('Siehe die Bauordnung| dazu.')
  })

  it('offers no change on a page that is only read', async () => {
    const { hover } = open(false)
    await hover('a')
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Adresse kopieren'])
  })
})

describe('a link under a finger', () => {
  const names = (): (string | null)[] => screen.queryAllByRole('button').map((button) => button.getAttribute('aria-label'))

  it('offers opening, copying, changing and removing it while the page is being written on', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    const { tap, view } = open()
    act(() => view.focus())
    expect(await tap()).toBe(false)
    expect(names()).toEqual(['Link öffnen', 'Adresse kopieren', 'Link ändern', 'Link entfernen'])
    expect(opened).not.toHaveBeenCalled()
    fireEvent.pointerLeave(bar() as HTMLElement, { pointerType: 'touch' })
    await act(async () => void vi.advanceTimersByTime(1000))
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Link öffnen' })))
    expect(opened).toHaveBeenCalledWith('https://example.org/bauordnung', '_blank', 'noopener,noreferrer')
    expect(bar()).toBeNull()
  })

  it('is left to open at once on a page nobody is writing on', async () => {
    const { tap } = open()
    expect(await tap()).toBe(true)
    expect(bar()).toBeNull()
  })
})
