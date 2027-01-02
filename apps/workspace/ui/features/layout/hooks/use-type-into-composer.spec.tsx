import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/test-utils'
import { SHORTCUTS_PREFERENCE_KEY } from '@/hooks/use-shortcuts-preference'
import { useTypeIntoComposer } from './use-type-into-composer'

const attachFiles = vi.fn()
let column: HTMLElement
let root: HTMLDivElement
let field: HTMLTextAreaElement
let answer: HTMLElement

const add = <T extends HTMLElement>(parent: HTMLElement, tag: string, attributes: Record<string, string> = {}): T => {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  return parent.appendChild(element) as T
}

const press = (target: EventTarget, key: string, { altGraph = false, ...init }: KeyboardEventInit & { altGraph?: boolean } = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'getModifierState', { value: (name: string) => name === 'AltGraph' && altGraph })
  act(() => void target.dispatchEvent(event))
  return event
}

const paste = (target: EventTarget, { text = '', files = [] }: { text?: string; files?: File[] }): Event => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { files, getData: (type: string) => (type === 'text/plain' ? text : '') },
  })
  act(() => void target.dispatchEvent(event))
  return event
}

const listen = ({ enabled = true, fileBeside = false } = {}) =>
  renderHook(() => useTypeIntoComposer({ textareaRef: { current: field }, composerRootRef: { current: root }, enabled, fileBeside, attachFiles }))

beforeEach(() => {
  attachFiles.mockClear()
  column = add(document.body, 'div', { 'data-chat-column': '' })
  answer = add(column, 'div', { tabindex: '0' })
  root = add<HTMLDivElement>(column, 'div')
  field = add<HTMLTextAreaElement>(root, 'textarea')
})

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('useTypeIntoComposer', () => {
  it('gives the message box the key that begins a text, and leaves writing it to the browser', () => {
    listen()
    answer.focus()
    expect(press(answer, 'U').defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(field)
  })

  it('writes after a draft, never over a part of it that was selected', () => {
    listen()
    field.value = 'Fluchtweg'
    field.setSelectionRange(0, 9)
    press(document.body, 'U')
    expect([field.selectionStart, field.selectionEnd]).toEqual([9, 9])
  })

  it.each([
    ['a dead key', 'Dead', {}],
    ['@ with AltGr', '@', { ctrlKey: true, altKey: true, altGraph: true }],
    ['@ with Option', '@', { altKey: true }],
  ])('takes %s', (_, key, init) => {
    listen()
    press(answer, key, init)
    expect(document.activeElement).toBe(field)
  })

  it.each([
    ['copying', 'c', { metaKey: true }],
    ['a browser command', 'f', { ctrlKey: true }],
    ['a menu of the browser', 'd', { altKey: true }],
    ['scrolling', ' ', {}],
    ['an arrow', 'ArrowDown', {}],
    ['the list of shortcuts', '?', { shiftKey: true }],
  ])('leaves %s alone', (_, key, init) => {
    listen()
    answer.focus()
    press(answer, key, init)
    expect(document.activeElement).toBe(answer)
  })

  it('leaves another field, an open window, a list and the rest of the page alone', () => {
    listen()
    const search = add<HTMLInputElement>(column, 'input')
    press(search, 'a')
    press(add(column, 'div', { role: 'listbox' }), 'a')
    press(add(document.body, 'nav'), 'a')
    add(document.body, 'div', { role: 'dialog' })
    press(document.body, 'a')
    expect(document.activeElement).not.toBe(field)
  })

  it('leaves the keys of a file beside the chat to the file, until the person is in the chat', () => {
    listen({ fileBeside: true })
    press(document.body, 'm')
    expect(document.activeElement).not.toBe(field)
    press(answer, 'm')
    expect(document.activeElement).toBe(field)
  })

  it('takes nothing where the person may not write', () => {
    listen({ enabled: false })
    press(answer, 'a')
    expect(document.activeElement).not.toBe(field)
  })

  it('keeps „g“ for the shortcuts, and writes both keys when the second one is none', () => {
    vi.useFakeTimers()
    listen()
    const jumps = (event: KeyboardEvent): void => {
      if (event.key === 'i') event.preventDefault()
    }
    window.addEventListener('keydown', jumps)
    press(answer, 'g')
    press(answer, 'i')
    act(() => vi.runAllTimers())
    expect(field.value).toBe('')
    press(answer, 'g')
    press(answer, 'r')
    act(() => vi.runAllTimers())
    expect(field.value).toBe('gr')
    field.value = ''
    field.blur()
    press(answer, 'g')
    press(answer, 'r')
    press(answer, 'o')
    expect(field.value).toBe('gr')
    window.removeEventListener('keydown', jumps)
  })

  it('takes „g“ like any letter once the shortcuts are off', () => {
    window.localStorage.setItem(SHORTCUTS_PREFERENCE_KEY, 'false')
    listen()
    press(answer, 'g')
    expect(document.activeElement).toBe(field)
  })

  it('pastes text after the draft, and attaches files', () => {
    listen()
    field.value = 'Siehe '
    expect(paste(answer, { text: 'OIB 2' }).defaultPrevented).toBe(true)
    expect(field.value).toBe('Siehe OIB 2')
    field.blur()
    const plan = new File(['x'], 'Plan.pdf')
    paste(document.body, { files: [plan] })
    expect(attachFiles).toHaveBeenCalledWith([plan])
  })

  it('takes a paste the browser sends to an old selection outside the chat', () => {
    listen()
    answer.focus()
    paste(add(document.body, 'p'), { text: 'OIB 2' })
    expect(field.value).toBe('OIB 2')
  })

  it('leaves a paste into another field alone', () => {
    listen()
    expect(paste(add<HTMLInputElement>(column, 'input'), { text: 'x' }).defaultPrevented).toBe(false)
  })
})
