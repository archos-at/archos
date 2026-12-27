import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { createdPage } from '../../hooks/new-page.fixtures'
import { newPageAsked, newPageGivenUp, newPageMade, pageJustMade, pageJustMadeOpened, takeTypedAhead } from './new-page-opening'

const press = (key: string, on: Element = document.body, init: KeyboardEventInit = {}): boolean => fireEvent.keyDown(on, { key, ...init })

describe('what is typed before a new page is there', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    newPageGivenUp()
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  it('is kept, and presses no button meanwhile', () => {
    newPageAsked()
    expect([press('J'), press('a'), press(' '), press('!')]).toEqual([false, false, false, false])
    expect(takeTypedAhead()).toEqual({ title: 'Ja !', text: null })
    expect(press('x')).toBe(true)
    expect(takeTypedAhead()).toEqual({ title: '', text: null })
  })

  it('holds a line for the title and the rest for the text, and one Enter while the key stays down', () => {
    newPageAsked()
    for (const key of ['A', 'Enter', 'b']) press(key)
    press('Enter', document.body, { repeat: true })
    for (const key of ['c', 'Enter', 'd']) press(key)
    expect(takeTypedAhead()).toEqual({ title: 'A', text: 'bc\nd' })
  })

  it('leaves shortcuts, and what is typed into another field, alone', () => {
    const field = document.body.appendChild(document.createElement('input'))
    newPageAsked()
    expect(press('k', document.body, { ctrlKey: true })).toBe(true)
    expect(press('a', field)).toBe(true)
    expect(takeTypedAhead().title).toBe('')
  })

  it.each([
    ['Escape', () => press('Escape')],
    ['a press elsewhere', () => fireEvent.pointerDown(document.body)],
    ['a page that never comes', () => vi.runAllTimers()],
  ])('gives the keyboard back on %s', (_, end) => {
    newPageAsked()
    end()
    expect(press('a')).toBe(true)
  })
})

describe('a page that was just made', () => {
  afterEach(newPageGivenUp)

  it('opens with what the server answered, once', () => {
    vi.useFakeTimers()
    newPageMade(createdPage({ id: 'p-1' }))
    expect(pageJustMade('p-2')).toBeNull()
    expect(pageJustMade('p-1')?.id).toBe('p-1')
    pageJustMadeOpened('p-1')
    vi.runAllTimers()
    vi.useRealTimers()
    expect(pageJustMade('p-1')).toBeNull()
  })
})
