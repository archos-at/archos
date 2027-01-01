import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fileViewFor, LIST_VIEW_ABOVE, useViewPreference } from './use-view-preference'

const files = (count: number, contentType = 'application/pdf') => Array.from({ length: count }, () => ({ contentType }))

describe('how a folder is drawn', () => {
  it('is a list on a phone and in a long folder, else tiles', () => {
    expect(fileViewFor(null, files(6), true)).toBe('list')
    expect(fileViewFor(null, files(6), false)).toBe('cards')
    expect(fileViewFor(null, files(LIST_VIEW_ABOVE + 1), false)).toBe('list')
  })

  it('keeps tiles on a phone where most files are pictures, whose names say nothing', () => {
    expect(fileViewFor(null, [...files(3, 'image/jpeg'), ...files(2)], true)).toBe('cards')
    expect(fileViewFor(null, [...files(2, 'image/jpeg'), ...files(3)], true)).toBe('list')
  })

  it('is what the reader chose, on a phone too', () => {
    expect(fileViewFor('cards', files(LIST_VIEW_ABOVE + 1), true)).toBe('cards')
    expect(fileViewFor('list', files(1), false)).toBe('list')
  })
})

describe('the view the reader keeps', () => {
  afterEach(() => window.localStorage.clear())

  it('is there from the first render, so a placeholder is never drawn in the other view', () => {
    window.localStorage.setItem('files.view', 'list')
    const drawn: (string | null)[] = []
    renderHook(() => {
      const [view] = useViewPreference()
      drawn.push(view)
    })
    expect(drawn[0]).toBe('list')
  })

  it('takes a new choice at once and remembers it', () => {
    const { result } = renderHook(() => useViewPreference())
    act(() => result.current[1]('cards'))
    expect(result.current[0]).toBe('cards')
    expect(window.localStorage.getItem('files.view')).toBe('cards')
  })
})
