import { createRef, type RefObject } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { newPageAsked, newPageGivenUp } from '../lib/new-page-opening'
import { PageTitle, type PageTitleHandle } from './page-title'

function open(title: string, handle?: RefObject<PageTitleHandle | null>, given: Record<string, string> = {}) {
  const onRename = vi.fn(async (asked: string) => given[asked] ?? asked)
  const onType = vi.fn()
  const onDone = vi.fn(() => (document.activeElement as HTMLElement | null)?.blur())
  render(
    <I18nProvider initialLocale="de">
      <PageTitle field={createRef<HTMLTextAreaElement>()} handle={handle} title={title} editable autoFocus onType={onType} onRename={onRename} onDone={onDone} />
    </I18nProvider>
  )
  const field = screen.getByTestId<HTMLTextAreaElement>('page-title')
  return {
    field,
    onType,
    onRename,
    onDone,
    write: (value: string, caret = value.length) => {
      fireEvent.change(field, { target: { value } })
      field.setSelectionRange(caret, caret)
    },
  }
}

const typeAhead = (...keys: string[]): void => {
  newPageAsked()
  for (const key of keys) fireEvent.keyDown(document.body, { key })
}

describe('PageTitle', () => {
  afterEach(newPageGivenUp)
  afterEach(() => void vi.restoreAllMocks())

  it('takes what was typed while the page was made, and goes on from there', () => {
    typeAhead('D', 'a', 'x', 'Backspace', 'c', 'h')
    const { field, onRename, onDone } = open('Unbenannte Seite')
    expect(field.value).toBe('Dach')
    expect(document.activeElement).toBe(field)
    expect(onDone).not.toHaveBeenCalled()
    fireEvent.blur(field)
    expect(onRename.mock.calls).toEqual([['Dach']])
  })

  it('goes on in the text when Enter was typed too', () => {
    typeAhead('D', 'a', 'c', 'h', 'Enter', 'J', 'a')
    const { onRename, onDone } = open('Unbenannte Seite')
    expect(onDone.mock.calls).toEqual([['Ja', 'after']])
    expect(onRename.mock.calls).toEqual([['Dach']])
  })

  it('takes back what Enter took out of it, with the caret where it was', () => {
    const handle = createRef<PageTitleHandle>()
    const { field, onDone, write, onRename } = open('Unbenannte Seite', handle)
    write('Besprechung Haus B', 'Besprechung'.length)
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onDone.mock.calls).toEqual([[' Haus B']])
    expect(field.value).toBe('Besprechung')
    act(() => handle.current?.takeBack(' Haus B'))
    expect(field.value).toBe('Besprechung Haus B')
    expect(document.activeElement).toBe(field)
    expect(field.selectionStart).toBe('Besprechung'.length)
    fireEvent.blur(field)
    expect(onRename).toHaveBeenLastCalledWith('Besprechung Haus B')
    act(() => handle.current?.giveAgain(' Haus B'))
    expect(field.value).toBe('Besprechung')
  })

  it('keeps the blank before the words Enter took, also once the name was saved without it', async () => {
    const handle = createRef<PageTitleHandle>()
    const { field, write, onRename } = open('Unbenannte Seite', handle)
    write('Dach Nord', 5)
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(field.value).toBe('Dach'))
    act(() => handle.current?.takeBack('Nord'))
    expect(field.value).toBe('Dach Nord')
    expect(field.selectionStart).toBe(5)
    fireEvent.blur(field)
    expect(onRename).toHaveBeenLastCalledWith('Dach Nord')
    act(() => handle.current?.giveAgain('Nord'))
    expect(onRename).toHaveBeenLastCalledWith('Dach')
  })

  it('is left downwards from its last line alone, and not while words are being marked', () => {
    const { field, write, onDone } = open('Dach')
    write('Dach und Fach', 4)
    vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
      return [{ top: this.startOffset < 9 ? 0 : 40 }] as unknown as DOMRectList
    })
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    field.setSelectionRange(10, 10)
    expect(fireEvent.keyDown(field, { key: 'ArrowDown', shiftKey: true })).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(false)
    expect(onDone.mock.calls).toEqual([['']])
    expect(field.parentElement?.childElementCount).toBe(1)
  })

  it('is empty until somebody names the page, and keeps the name it had when it is left empty', () => {
    const { field, write, onRename } = open('Unbenannte Seite 2')
    expect(field.value).toBe('')
    expect(document.activeElement).toBe(field)
    write('  ')
    fireEvent.blur(field)
    expect(onRename).not.toHaveBeenCalled()
  })

  it('tells every name as it is typed, so that it can be saved before somebody leaves the field', () => {
    const { write, onType, onRename } = open('Unbenannte Seite')
    write('Besprechung')
    write('Besprechung  Haustechnik ')
    expect(onType.mock.calls).toEqual([['Besprechung'], ['Besprechung Haustechnik']])
    expect(onRename).not.toHaveBeenCalled()
  })

  it('shows the name it was given, once somebody leaves the field, when the one they typed is taken', async () => {
    const { field, write } = open('Unbenannte Seite', undefined, { Besprechung: 'Besprechung 2' })
    write('Besprechung')
    expect(field.value).toBe('Besprechung')
    fireEvent.blur(field)
    await waitFor(() => expect(field.value).toBe('Besprechung 2'))
  })

  it('shows a name given elsewhere, also with the caret in it, but not over one being typed', () => {
    const onRename = vi.fn(async (asked: string) => asked)
    const titled = (title: string) => (
      <I18nProvider initialLocale="de">
        <PageTitle field={createRef<HTMLTextAreaElement>()} title={title} editable autoFocus={false} onType={vi.fn()} onRename={onRename} onDone={vi.fn()} />
      </I18nProvider>
    )
    const { rerender } = render(titled('Dach'))
    const field = screen.getByTestId<HTMLTextAreaElement>('page-title')
    act(() => field.focus())
    rerender(titled('Dachstuhl'))
    expect(field.value).toBe('Dachstuhl')
    fireEvent.change(field, { target: { value: 'Dachstuhl Nord' } })
    rerender(titled('Kran'))
    expect(field.value).toBe('Dachstuhl Nord')
    fireEvent.blur(field)
    expect(onRename.mock.calls).toEqual([['Dachstuhl Nord']])
  })

  it('stays one line when several are pasted into it', () => {
    const { field, write, onRename } = open('Dach')
    write('Dach Nord\nTraufe\tOst')
    expect(field.value).toBe('Dach Nord Traufe Ost')
    fireEvent.blur(field)
    expect(onRename.mock.calls).toEqual([['Dach Nord Traufe Ost']])
  })

  it('keeps every sign as it was typed, a slash too', async () => {
    const { field, write, onType, onRename } = open('Unbenannte Seite')
    write('Details 1/50, EG\\OG')
    expect(field.value).toBe('Details 1/50, EG\\OG')
    expect(onType).toHaveBeenLastCalledWith('Details 1/50, EG\\OG')
    fireEvent.blur(field)
    await waitFor(() => expect(onRename.mock.calls).toEqual([['Details 1/50, EG\\OG']]))
    expect(field.value).toBe('Details 1/50, EG\\OG')
  })

  it('hands the words behind the caret to the text on Enter and names the page once', () => {
    const { field, write, onRename, onDone } = open('Unbenannte Seite')
    write('Dach Die Attika bleibt.', 5)
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onDone.mock.calls).toEqual([['Die Attika bleibt.']])
    expect(onRename.mock.calls).toEqual([['Dach']])
  })

  it('takes nothing along when the caret only moves down', () => {
    const { field, write, onDone } = open('Dach')
    write('Dach und Fach', 4)
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(onDone.mock.calls).toEqual([['']])
    expect(field.value).toBe('Dach und Fach')
  })
})
