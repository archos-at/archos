import { describe, expect, it } from 'vitest'
import { compareKeyAction, keyBelongsToTarget } from './keys'

describe('compareKeyAction', () => {
  it('turns pages with the arrows', () => {
    expect(compareKeyAction({ key: 'ArrowRight' })).toEqual({ type: 'page', delta: 1 })
    expect(compareKeyAction({ key: 'ArrowLeft' })).toEqual({ type: 'page', delta: -1 })
  })

  it('turns pages with Page Up / Down and goes to the ends with Home and End', () => {
    expect(compareKeyAction({ key: 'PageDown' })).toEqual({ type: 'page', delta: 1 })
    expect(compareKeyAction({ key: 'PageUp' })).toEqual({ type: 'page', delta: -1 })
    expect(compareKeyAction({ key: 'Home' })).toEqual({ type: 'edge', edge: 'first' })
    expect(compareKeyAction({ key: 'End' })).toEqual({ type: 'edge', edge: 'last' })
  })

  it('switches mode with 1, 2 and 3', () => {
    expect(compareKeyAction({ key: '1' })).toEqual({ type: 'mode', mode: 'side' })
    expect(compareKeyAction({ key: '2' })).toEqual({ type: 'mode', mode: 'overlay' })
    expect(compareKeyAction({ key: '3' })).toEqual({ type: 'mode', mode: 'swipe' })
  })

  it('folds and opens the change list with L', () => {
    expect(compareKeyAction({ key: 'l' })).toEqual({ type: 'changes' })
    expect(compareKeyAction({ key: 'L', shiftKey: true })).toEqual({ type: 'changes' })
    expect(compareKeyAction({ key: 'l', metaKey: true })).toBeNull()
  })

  it('steps through the changes with J and K', () => {
    expect(compareKeyAction({ key: 'j' })).toEqual({ type: 'change', delta: 1 })
    expect(compareKeyAction({ key: 'K', shiftKey: true })).toEqual({ type: 'change', delta: -1 })
    expect(compareKeyAction({ key: 'j', ctrlKey: true })).toBeNull()
  })

  it('zooms with plus and minus, and fits with 0 as in the other viewers', () => {
    expect(compareKeyAction({ key: '+' })).toEqual({ type: 'zoom', direction: 1 })
    expect(compareKeyAction({ key: '-' })).toEqual({ type: 'zoom', direction: -1 })
    expect(compareKeyAction({ key: '0' })).toEqual({ type: 'fit' })
    expect(compareKeyAction({ key: '0', metaKey: true })).toEqual({ type: 'fit' })
    expect(compareKeyAction({ key: '+', metaKey: true })).toBeNull()
  })

  it('leaves everything else, and every chord, to the browser', () => {
    expect(compareKeyAction({ key: '4' })).toBeNull()
    expect(compareKeyAction({ key: 'Escape' })).toBeNull()
    expect(compareKeyAction({ key: '1', metaKey: true })).toBeNull()
    expect(compareKeyAction({ key: 'ArrowRight', ctrlKey: true })).toBeNull()
    expect(compareKeyAction({ key: 'ArrowRight', altKey: true })).toBeNull()
  })
})

describe('keyBelongsToTarget', () => {
  const make = (html: string): HTMLElement => {
    const host = document.createElement('div')
    host.innerHTML = html
    return host.firstElementChild as HTMLElement
  }

  it('lets a text field keep every key', () => {
    expect(keyBelongsToTarget('1', make('<input type="text">'))).toBe(true)
    expect(keyBelongsToTarget('ArrowLeft', make('<textarea></textarea>'))).toBe(true)
    expect(keyBelongsToTarget('l', make('<input type="text">'))).toBe(true)
  })

  it('lets a range and the swipe divider keep the arrows but not the digits', () => {
    const range = make('<input type="range">')
    expect(keyBelongsToTarget('ArrowRight', range)).toBe(true)
    expect(keyBelongsToTarget('2', range)).toBe(false)
    const divider = make('<div role="slider" tabindex="0"></div>')
    expect(keyBelongsToTarget('ArrowLeft', divider)).toBe(true)
    expect(keyBelongsToTarget('Home', divider)).toBe(true)
    expect(keyBelongsToTarget('End', range)).toBe(true)
    expect(keyBelongsToTarget('3', divider)).toBe(false)
  })
})
