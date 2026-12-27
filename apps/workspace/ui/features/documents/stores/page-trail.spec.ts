import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FileItem } from '../file-types'
import { useFilePreviewStore } from './file-preview-store'
import { followPages, forgetTrail, linkFollowed, standOn, stepBefore, usePageTrail } from './page-trail'

const fileOf = (id: string): FileItem => ({ id, filename: `${id}.md` }) as FileItem
const show = (id: string): void => useFilePreviewStore.getState().open(fileOf(id), 'expanded', {})
const follow = (from: string, top: number, to: string): void => {
  const leave = standOn(from, () => top)
  linkFollowed(fileOf(from), `Page ${from}`, to)
  leave()
  show(to)
}
const cameTo = (id: string): string | null => stepBefore(usePageTrail.getState(), id)?.from.id ?? null

let stop: () => void

beforeEach(() => {
  forgetTrail()
  stop = followPages()
  show('a')
})
afterEach(() => {
  stop()
  forgetTrail()
  useFilePreviewStore.getState().close()
})

describe('the way through linked pages', () => {
  it('leads back one page at a time, each to where its reader stood', () => {
    follow('a', 120, 'b')
    follow('b', 340, 'c')
    expect(cameTo('c')).toBe('b')
    show('b')
    expect(usePageTrail.getState().returnTo).toEqual({ id: 'b', top: 340 })
    expect(cameTo('b')).toBe('a')
    show('a')
    expect(usePageTrail.getState().returnTo).toEqual({ id: 'a', top: 120 })
    expect(cameTo('a')).toBeNull()
  })

  it('knows the page before after the browser’s step forward', () => {
    follow('a', 0, 'b')
    show('a')
    show('b')
    expect(cameTo('b')).toBe('a')
  })

  it('takes the new way when another link is followed from a page gone back to', () => {
    follow('a', 0, 'b')
    show('a')
    follow('a', 50, 'c')
    expect(usePageTrail.getState().steps.map(({ to }) => to)).toEqual(['c'])
  })

  it('ends with a page nobody was linked to', () => {
    follow('a', 0, 'b')
    show('z')
    expect(cameTo('z')).toBeNull()
    expect(usePageTrail.getState().steps).toEqual([])
  })

  it('waits for the page a link leads to until it is there', () => {
    linkFollowed(fileOf('a'), 'Page a', 'b')
    expect(usePageTrail.getState().awaited).toBe('b')
    show('b')
    expect(usePageTrail.getState().awaited).toBeNull()
  })
})
