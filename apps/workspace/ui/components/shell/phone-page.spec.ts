import { describe, expect, it } from 'vitest'

import { nav } from '@/i18n/dictionaries/en/nav'
import { phonePageTitle, returnsToLastPage } from './phone-page'

const titleOf = (pathname: string): unknown => {
  const label = phonePageTitle(pathname)
  return label?.namespace === 'nav'
    ? label.key.split('.').reduce<unknown>((words, step) => (words as Record<string, unknown>)[step], nav)
    : label?.key
}

describe('the title a phone shows in the bar', () => {
  it('names the page itself, never the words of a way back', () => {
    expect(titleOf('/app/projects/p1/files/decisions')).toBe('Documents')
    expect(titleOf('/app/projects/p1/open-points')).toBe('Open points')
    expect(titleOf('/app/projects/p1/settings/members')).toBe('Project settings')
    expect(titleOf('/app/projects/p1/members')).toBe('Project team')
    expect(titleOf('/app/organization/budgets')).toBe('Organization')
    expect(titleOf('/app/profile')).toBe('Profile')
    expect(titleOf('/app/memory')).toBe('My memory')
    expect(titleOf('/app/profile/connectors')).toBe('My connectors')
    expect(titleOf('/app/whats-new')).toBe("What's new")
    expect(titleOf('/app/personal-shelf')).toBe('My files')
    expect(titleOf('/app/office-shelf')).toBe('Office library')
    expect(titleOf('/app/base-knowledge')).toBe('Office library')
    expect(titleOf('/app/projects/p1/topics')).toBe('Topics')
    expect(titleOf('/app/search')).toBe('Search')
    expect(titleOf('/app/inbox')).toBe('inbox.navLabel')
  })

  it('offers the way back on the pages opened from anywhere, not on the places of the menu', () => {
    expect(['/app/organization/models', '/app/profile', '/app/profile/connectors', '/app/inbox'].every(returnsToLastPage)).toBe(true)
    expect(['/app/projects/p1/files', '/app/personal-shelf', '/app/search'].some(returnsToLastPage)).toBe(false)
  })
})
