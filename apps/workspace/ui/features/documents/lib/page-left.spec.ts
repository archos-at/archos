import { beforeEach, describe, expect, it } from 'vitest'
import { leavePageAt, pageLeftAt, PAGES_LEFT_KEPT, PAGES_LEFT_KEY } from './page-left'

beforeEach(() => window.localStorage.clear())

describe('the page a document was left at', () => {
  it('is the last one shown, for each document its own', () => {
    leavePageAt('report', 14)
    leavePageAt('plan', 3)
    leavePageAt('report', 15)
    expect(pageLeftAt('report')).toBe(15)
    expect(pageLeftAt('plan')).toBe(3)
    expect(pageLeftAt('unread')).toBeNull()
  })

  it('is forgotten on the first page', () => {
    leavePageAt('report', 14)
    leavePageAt('report', 1)
    expect(pageLeftAt('report')).toBeNull()
  })

  it('keeps the newest documents only', () => {
    for (let index = 0; index <= PAGES_LEFT_KEPT; index += 1) leavePageAt(`document-${index}`, 2)
    expect(pageLeftAt('document-0')).toBeNull()
    expect(pageLeftAt(`document-${PAGES_LEFT_KEPT}`)).toBe(2)
  })

  it('reads nothing out of a broken entry', () => {
    window.localStorage.setItem(PAGES_LEFT_KEY, '[["report","14"],["plan"],7]')
    expect(pageLeftAt('report')).toBeNull()
    window.localStorage.setItem(PAGES_LEFT_KEY, '{')
    expect(pageLeftAt('report')).toBeNull()
  })
})
