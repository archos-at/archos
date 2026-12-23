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

  it('writes a dash for the slash no name can hold, and keeps the caret where it was', () => {
    const { field, onType } = open('Unbenannte Seite')
    fireEvent.change(field, { target: { value: 'EG/OG Haus B', selectionStart: 3, selectionEnd: 3 } })
    expect(field.value).toBe('EG-OG Haus B')
    expect(onType).toHaveBeenLastCalledWith('EG-OG Haus B')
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
