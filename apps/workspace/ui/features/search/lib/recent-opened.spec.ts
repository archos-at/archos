import { beforeEach, describe, expect, it } from 'vitest'

import { SEARCH_FIXTURE_RESPONSE } from '@/app/dev/_fixtures/search'
import { RECENT_OPENED_MAX, RECENT_PAGES_MAX, openedEntry, readRecentOpened, readRecentPages, recentOpenedKey, rememberOpened, type OpenedEntry } from './recent-opened'

const documents = SEARCH_FIXTURE_RESPONSE.sections.document!.hits
const conversation = SEARCH_FIXTURE_RESPONSE.sections.conversation!.hits[0]
const ME = 'org_1:user_1'
const KEY = recentOpenedKey(ME)

describe('what was opened from the search window', () => {
  beforeEach(() => window.localStorage.clear())

  it('puts the newest first, keeps one row per place, and no more than the window shows', () => {
    for (const hit of documents) rememberOpened(ME, openedEntry(hit))
    rememberOpened(ME, openedEntry(conversation))
    const again = rememberOpened(ME, openedEntry(documents[0]))
    expect(again[0].href).toBe(openedEntry(documents[0]).href)
    expect(again.filter((entry) => entry.href === again[0].href)).toHaveLength(1)
    expect(again.length).toBeLessThanOrEqual(RECENT_OPENED_MAX)
    expect(readRecentOpened(ME)).toEqual(again)
  })

  it('reads nothing from a record it does not understand, and no link that leaves the app', () => {
    window.localStorage.setItem(KEY, 'not json')
    expect(readRecentOpened(ME)).toEqual([])
    const entry = openedEntry(conversation)
    window.localStorage.setItem(KEY, JSON.stringify([{ ...entry, href: 'https://example.org/' }, { title: 3 }, entry]))
    expect(readRecentOpened(ME)).toEqual([entry])
  })

  it('keeps one list per person and office: the next account on this browser sees none of it', () => {
    rememberOpened(ME, openedEntry(conversation))
    expect(readRecentOpened('org_1:user_2')).toEqual([])
    expect(readRecentOpened('org_2:user_1')).toEqual([])
  })

  describe('the pages among it', () => {
    const page = (name: string): OpenedEntry => ({ ...openedEntry(documents[0]), title: name, href: `/app/projects/p1/files?doc=${name}`, page: true })

    it('stay known when plans and chats fill the window, and never more of them than a list shows', () => {
      for (let count = 1; count <= RECENT_PAGES_MAX + 2; count += 1) rememberOpened(ME, page(`Seite ${count}`))
      for (const hit of [...documents, conversation]) rememberOpened(ME, openedEntry(hit))
      const pages = readRecentPages(ME)
      expect(pages).toHaveLength(RECENT_PAGES_MAX)
      expect(pages[0].title).toBe(`Seite ${RECENT_PAGES_MAX + 2}`)
      expect(readRecentOpened(ME)).toHaveLength(RECENT_OPENED_MAX)
    })

    it('stay pages when one is opened from a list that does not say what it is', () => {
      rememberOpened(ME, page('Protokoll'))
      const { page: _unsaid, ...listed } = page('Protokoll')
      rememberOpened(ME, listed)
      expect(readRecentPages(ME)).toHaveLength(1)
    })
  })
})
