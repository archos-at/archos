import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { I18nProvider } from '@/i18n'
import { MAX_PASSAGE_CHARS, PASSAGE_SOURCE_ATTRIBUTE } from '../../lib/selected-passage'
import type { FileViewState } from '../../lib/file-view-machine'
import { PassageMenu } from './passage-menu'

const IDLE: FileViewState = { tool: null, wait: null, layers: [] }

function selectedText(text: string): HTMLElement {
  const source = document.createElement('div')
  source.setAttribute(PASSAGE_SOURCE_ATTRIBUTE, 'doc-1')
  source.textContent = text
  document.body.append(source)
  const range = document.createRange()
  range.selectNodeContents(source)
  document.getSelection()!.removeAllRanges()
  document.getSelection()!.addRange(range)
  render(
    <I18nProvider initialLocale="en" fixedLocale>
      <PassageMenu container={source} documentId="doc-1" view={IDLE} onAsk={null} onMark={null} file={[]} />
    </I18nProvider>
  )
  fireEvent.contextMenu(source, { clientX: 120, clientY: 210 })
  return source
}

beforeAll(() => {
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(100, 200, 300, 20)
})

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('a right-click on selected words', () => {
  it('copies every selected character, past the length an Anmerkung quotes', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard)
    const long = 'Brandabschnitt '.repeat(Math.ceil(MAX_PASSAGE_CHARS / 15) + 10).trim()
    selectedText(long)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith(long)
  })

  it('says so when the words could not be copied', async () => {
    const failed = vi.spyOn(toast, 'error')
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText: () => Promise.reject(new Error('denied')) } as unknown as Clipboard)
    selectedText('Fluchtweg 1,20 m')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }))
    await waitFor(() => expect(failed).toHaveBeenCalledWith('Could not copy'))
  })
})
