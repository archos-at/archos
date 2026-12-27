import { describe, expect, it } from 'vitest'
import { documentNameMatchKey } from '@/lib/documents/name-match'
import { nextFreeDocumentName } from '@/lib/documents/next-free-name'
import { pages as de } from '@/i18n/dictionaries/de/pages'
import { pages as en } from '@/i18n/dictionaries/en/pages'
import { hrefAtPassage, hrefOfDocument, isUntitled, shelfOfPage } from './page-place'

describe('isUntitled', () => {
  it.each([de.untitled, en.untitled])('knows %s, and the name the next one of it gets in the same folder', (untitled) => {
    const second = nextFreeDocumentName(`${untitled}.md`, new Set([documentNameMatchKey(`${untitled}.md`)]))
    expect([untitled, second.replace(/\.md$/, '')].map(isUntitled)).toEqual([true, true])
  })

  it('leaves a name a person gave alone', () => {
    expect(['Unbenannte Seiten', 'Bauteil 2', ''].map(isUntitled)).toEqual([false, false, false])
  })
})

describe('where a page lies', () => {
  it('opens in its project, in the office library or among the own files', () => {
    expect(hrefOfDocument({ scope: 'project', projectId: 'p1' }, 'd1')).toBe('/app/projects/p1/files?doc=d1')
    expect(hrefOfDocument({ scope: 'office_shelf', projectId: null }, 'd1')).toBe('/app/office-shelf?doc=d1')
  })

  it('opens at the page and the words a link names, in place of the ones it named before', () => {
    const href = hrefOfDocument({ scope: 'personal', projectId: null }, 'd1')
    expect(hrefAtPassage(href, { page: 4, highlight: 'nutzbare Breite' })).toBe(`${href}&page=4&highlight=nutzbare+Breite`)
    expect(hrefAtPassage(`${href}&page=4&highlight=x`, { highlight: 'Podeste' })).toBe(`${href}&highlight=Podeste`)
  })

  it('puts a page inside it on the same shelf', () => {
    expect(shelfOfPage({ scope: 'project', projectId: 'p1' })).toEqual({ projectId: 'p1' })
    expect(shelfOfPage({ scope: 'personal', projectId: null })).toEqual({ scope: 'personal' })
  })
})
