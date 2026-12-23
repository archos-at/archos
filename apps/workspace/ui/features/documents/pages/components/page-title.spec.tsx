import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { PageTitle } from './page-title'

function open(title: string) {
  const onRename = vi.fn()
  const onDone = vi.fn(() => (document.activeElement as HTMLElement | null)?.blur())
  render(
    <I18nProvider initialLocale="de">
      <PageTitle field={createRef<HTMLTextAreaElement>()} title={title} editable autoFocus onRename={onRename} onDone={onDone} />
    </I18nProvider>
  )
  const field = screen.getByTestId<HTMLTextAreaElement>('page-title')
  return {
    field,
    onRename,
    onDone,
    write: (value: string, caret = value.length) => {
      fireEvent.change(field, { target: { value } })
      field.setSelectionRange(caret, caret)
    },
  }
}

describe('PageTitle', () => {
  it('is empty until somebody names the page, and keeps the name it had when it is left empty', () => {
    const { field, write, onRename } = open('Unbenannte Seite 2')
    expect(field.value).toBe('')
    expect(document.activeElement).toBe(field)
    write('  ')
    fireEvent.blur(field)
    expect(onRename).not.toHaveBeenCalled()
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
