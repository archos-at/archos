import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@/test-utils'
import { WHATS_NEW_FIXTURE } from './fixtures'
import { WhatsNewList, groupByArea, weekTitle, whatsNewHref } from './whats-new-list'

describe('WhatsNewList', () => {
  it('offers every area that has changes, with its count, and links each to its filtered page', () => {
    render(<WhatsNewList list={WHATS_NEW_FIXTURE} />)
    const filter = screen.getByRole('navigation', { name: 'Show changes in' })
    expect(within(filter).getByRole('link', { name: 'All areas' })).toHaveAttribute('aria-current', 'page')
    expect(within(filter).getByRole('link', { name: /Search/ })).toHaveAttribute('href', '/app/whats-new?area=search')
    expect(within(filter).queryByRole('link', { name: /Building models/ })).toBeNull()
  })

  it('groups changes by area in the vocabulary’s order, whatever order they arrive in', () => {
    const groups = groupByArea([
      { section: 'features', area: 'general', text: 'a' },
      { section: 'features', area: 'documents', text: 'b' },
      { section: 'features', area: 'general', text: 'c' },
    ])
    expect(groups.map((group) => [group.area, group.notes.map((note) => note.text)])).toEqual([
      ['documents', ['b']],
      ['general', ['a', 'c']],
    ])
  })

  it('pages by cursor links that keep the area', () => {
    render(<WhatsNewList list={{ ...WHATS_NEW_FIXTURE, area: 'documents', cursor: '2026-W46' }} />)
    const pager = screen.getByRole('navigation', { name: 'Pages of weeks' })
    expect(within(pager).getByRole('link', { name: 'Newest weeks' })).toHaveAttribute('href', '/app/whats-new?area=documents')
    expect(within(pager).getByRole('link', { name: 'Older weeks' })).toHaveAttribute(
      'href',
      '/app/whats-new?area=documents&cursor=2026-W44',
    )
  })

  it('titles a week by its dates in the reader’s language', () => {
    const week = WHATS_NEW_FIXTURE.weeks[1]
    expect(weekTitle(week, 'de')).toBe('26. Oktober – 1. November 2026')
    expect(whatsNewHref('/app/whats-new', null)).toBe('/app/whats-new')
    expect(whatsNewHref('/dev/whats-new', 'search', null, { data: 'real' })).toBe('/dev/whats-new?data=real&area=search')
  })

  it('marks a fold the pointer opened, so its content fades in, and leaves a keyboard-opened one alone', () => {
    const { container } = render(<WhatsNewList list={WHATS_NEW_FIXTURE} />)
    const folds = [...container.querySelectorAll('details')]
    expect(folds.length).toBeGreaterThan(1)
    expect(folds.some((fold) => fold.hasAttribute('data-opened'))).toBe(false)
    fireEvent.click(folds[0].querySelector('summary')!, { detail: 0 })
    expect(folds[0]).not.toHaveAttribute('data-opened')
    fireEvent.click(folds[1].querySelector('summary')!, { detail: 1 })
    expect(folds[1]).toHaveAttribute('data-opened')
    fireEvent.click(folds[1].querySelector('summary')!, { detail: 0 })
    expect(folds[1]).not.toHaveAttribute('data-opened')
  })
})
