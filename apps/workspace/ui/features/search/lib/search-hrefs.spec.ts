// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readDocumentLocus } from '@/features/documents/lib/document-locus'
import { readDocumentBack, readReviewParams } from '@/features/documents/lib/open-review'
import type { SearchPassage } from '@/lib/search/search-wire'
import { savedScopeRunsOn } from './search-surface'
import { annotationHitHref, documentFolderHref, documentHitHref, documentLinkHref, documentReviewHitHref, folderHitHref, savedSearchHref, searchPageBack, searchReturnPath, withSearchOrigin } from './search-hrefs'

describe('documentReviewHitHref', () => {
  const SEARCH = '/app/search?q=Brandschutz'
  const read = (href: string): URL => new URL(href, 'https://piloti.test')

  it('opens the document’s Prüfansicht on its shelf, at no mark, returning to the search', () => {
    const project = read(documentReviewHitHref({ id: 'd1', shelf: 'project', projectId: 'p1' }, { back: SEARCH }))
    expect(project.pathname).toBe('/app/projects/p1/files')
    expect(readReviewParams(project.searchParams)).toMatchObject({ documentId: 'd1', open: true, back: SEARCH })
    expect(project.searchParams.get('mark')).toBeNull()
    const shelf = read(documentReviewHitHref({ id: 'd2', shelf: 'office_shelf', projectId: null }, { back: SEARCH }))
    expect(shelf.pathname).toBe('/app/office-shelf')
    expect(readReviewParams(shelf.searchParams)).toMatchObject({ documentId: 'd2', open: true, back: SEARCH })
  })
})

const projectHit = (passage: SearchPassage | null = null) => ({ id: 'd1', shelf: 'project', projectId: 'p1', passage }) as const

describe('documentHitHref', () => {
  it('opens a document without a passage in its shelf preview', () => {
    expect(documentHitHref(projectHit())).toBe('/app/projects/p1/files?doc=d1')
    expect(documentHitHref({ id: 'd2', shelf: 'office_shelf', projectId: null })).toBe('/app/office-shelf?doc=d2')
  })

  it('opens a document with a passage at its page, the passage to light up', () => {
    const href = documentHitHref(projectHit({ text: 'Die maximale Gehweglänge beträgt 34 m', page: 7 }))
    const url = new URL(href, 'https://piloti.test')
    expect(url.pathname).toBe('/app/projects/p1/files')
    expect(readDocumentLocus(url.searchParams, 'd1')).toEqual({ page: 7, highlight: 'Die maximale Gehweglänge beträgt 34 m' })
  })

  it('carries the passage alone when it has no page', () => {
    const href = documentHitHref({ id: 'd2', shelf: 'office_shelf', projectId: null, passage: { text: 'REI 90', page: null } })
    expect(href).toBe('/app/office-shelf?doc=d2&highlight=REI+90')
  })

  it('carries the passage alone for a file without pages, whatever the index counted', () => {
    const href = documentHitHref({ id: 'd2', shelf: 'office_shelf', projectId: null, filename: 'Bürostandards.md', passage: { text: 'REI 90', page: 2 } })
    expect(href).toBe('/app/office-shelf?doc=d2&highlight=REI+90')
  })
})

describe('documentLinkHref and documentFolderHref', () => {
  it('passes on the document itself, absolute, without the passage or a way back', () => {
    expect(documentLinkHref({ id: 'd1', shelf: 'project', projectId: 'p1' }, 'https://piloti.test')).toBe('https://piloti.test/app/projects/p1/files?doc=d1')
    expect(documentLinkHref({ id: 'd2', shelf: 'office_shelf', projectId: null }, 'https://piloti.test')).toBe('https://piloti.test/app/office-shelf?doc=d2')
  })

  it('shows the folder a document lies in, and the shelf’s top level for one at its root', () => {
    expect(documentFolderHref({ shelf: 'project', projectId: 'p1', folderId: 'f1' })).toBe('/app/projects/p1/files?folder=f1')
    expect(documentFolderHref({ shelf: 'office_shelf', projectId: null, folderId: null })).toBe('/app/office-shelf')
  })
})

describe('the other hits', () => {
  it('open where the workspace shows them', () => {
    expect(annotationHitHref({ id: 'a1', documentId: 'd1', projectId: 'p1' })).toBe('/app/projects/p1/files?doc=d1&review=1&mark=a1')
    expect(folderHitHref({ id: 'f1', shelf: 'office_shelf', projectId: null })).toBe('/app/office-shelf?folder=f1')
  })
})

describe('where a saved search runs', () => {
  const PROJECT = '0b6f0c1e-3a55-4c0e-9a1d-7f2b5d0e1a01'
  const FOLDER = '5d1a2c3b-1111-4a2b-8c3d-000000000001'
  const query = { text: 'Statik', filters: { currentOnly: true } }

  it('opens the place it was saved in', () => {
    const href = (scope: Parameters<typeof savedSearchHref>[0]['scope']): string => savedSearchHref({ scope, query })
    expect(href({ scope: 'office_and_own' })).toBe('/app/search?q=Statik')
    expect(href({ scope: 'project', projectId: PROJECT })).toBe(`/app/search?q=Statik&project=${PROJECT}`)
    expect(href({ projectId: PROJECT })).toBe(`/app/search?q=Statik&project=${PROJECT}`)
    expect(href({ scope: 'project', projectId: PROJECT, folderId: FOLDER })).toBe(`/app/projects/${PROJECT}/files?q=Statik&mode=search&folder=${FOLDER}&within=folder`)
    expect(href({ scope: 'office_shelf' })).toBe('/app/office-shelf?q=Statik&mode=search')
    expect(href({ scope: 'personal', folderId: FOLDER })).toBe(`/app/personal-shelf?q=Statik&mode=search&folder=${FOLDER}&within=folder`)
  })

  it('opens as the plan list it was saved as', () => {
    expect(savedSearchHref({ scope: {}, query: { ...query, kinds: ['document'] }, display: { view: 'register', columns: ['title', 'folder'] } })).toBe(
      '/app/search?q=Statik&view=register&cols=title%2Cfolder'
    )
  })

  it('stays on the page that asks the same place, and leaves every other', () => {
    expect(savedScopeRunsOn({ kind: 'office' }, {})).toBe(true)
    expect(savedScopeRunsOn({ kind: 'office' }, { scope: 'project', projectId: PROJECT })).toBe(true)
    expect(savedScopeRunsOn({ kind: 'office' }, { scope: 'project', projectId: PROJECT, folderId: FOLDER })).toBe(false)
    expect(savedScopeRunsOn({ kind: 'office' }, { scope: 'office_shelf' })).toBe(false)
    expect(savedScopeRunsOn({ kind: 'project', projectId: PROJECT, folderId: null }, { scope: 'project', projectId: PROJECT })).toBe(true)
    expect(savedScopeRunsOn({ kind: 'project', projectId: FOLDER }, { scope: 'project', projectId: PROJECT })).toBe(false)
    expect(savedScopeRunsOn({ kind: 'project', projectId: PROJECT }, { scope: 'office_and_own' })).toBe(false)
    expect(savedScopeRunsOn({ kind: 'personal', folderId: FOLDER }, { scope: 'personal' })).toBe(false)
    expect(savedScopeRunsOn({ kind: 'office_shelf', folderId: FOLDER }, { scope: 'office_shelf', folderId: FOLDER })).toBe(true)
  })
})

describe('back to the search', () => {
  const SEARCH = '/app/search?q=Brandschutz&view=register&type=plan&sort=planNumber&dir=desc'
  const read = (href: string): URL => new URL(href, 'https://piloti.test')

  it('takes the search page as it stands, with its own way out but without a back handed to a shelf', () => {
    expect(searchReturnPath('/app/search', 'q=Brandschutz&view=register')).toBe('/app/search?q=Brandschutz&view=register')
    expect(searchReturnPath('/app/search', 'q=REI&back=%2Fapp%2Fchat')).toBe('/app/search?q=REI&back=%2Fapp%2Fchat')
    expect(searchReturnPath('/app/projects/p1/files', 'mode=search&q=REI&back=%2Fapp%2Finbox')).toBe('/app/projects/p1/files?mode=search&q=REI')
    expect(searchReturnPath('/app/search', '')).toBe('/app/search')
  })

  it('puts the search on a document hit, beside its page and passage', () => {
    const url = read(documentHitHref(projectHit({ text: 'REI 90 Trennwand', page: 4 }), { back: SEARCH }))
    expect(url.pathname).toBe('/app/projects/p1/files')
    expect(readDocumentBack(url.searchParams)).toBe(SEARCH)
    expect(readDocumentLocus(url.searchParams, 'd1')).toEqual({ page: 4, highlight: 'REI 90 Trennwand' })
  })

  it('opens an annotation hit in the review, returning to the search on closing', () => {
    const project = read(annotationHitHref({ id: 'a1', documentId: 'd1', projectId: 'p1' }, { back: SEARCH }))
    expect(project.pathname).toBe('/app/projects/p1/files')
    expect(readReviewParams(project.searchParams)).toMatchObject({ documentId: 'd1', open: true, annotationId: 'a1', back: SEARCH })
    const shelf = read(annotationHitHref({ id: 'a2', documentId: 'd2', projectId: null }, { back: SEARCH }))
    expect(shelf.pathname).toBe('/app/office-shelf')
    expect(readReviewParams(shelf.searchParams)).toMatchObject({ documentId: 'd2', open: true, annotationId: 'a2', back: SEARCH })
  })

  it('drops a back that leaves the app', () => {
    for (const back of ['https://evil.example/app/search', '//evil.example/app/search', '/\\evil.example', 'javascript:alert(1)', '/api/search']) {
      expect(documentHitHref(projectHit(), { back })).toBe('/app/projects/p1/files?doc=d1')
      expect(annotationHitHref({ id: 'a1', documentId: 'd1', projectId: 'p1' }, { back })).toBe('/app/projects/p1/files?doc=d1&review=1&mark=a1')
    }
  })
})

describe('the way out of the search page', () => {
  const at = (path: string): Pick<Location, 'pathname' | 'search'> => {
    const [pathname, query = ''] = path.split('?')
    return { pathname, search: query ? `?${query}` : '' }
  }

  it('remembers the page the search was opened from, with its query', () => {
    expect(withSearchOrigin('/app/search?q=REI', at('/app/projects/p1/chat?session=s1'))).toBe(
      '/app/search?q=REI&back=%2Fapp%2Fprojects%2Fp1%2Fchat%3Fsession%3Ds1'
    )
  })

  it('keeps the first way out when the search is refined from the search page itself', () => {
    const open = withSearchOrigin('/app/search?q=REI', at('/app/office-shelf'))
    expect(withSearchOrigin('/app/search?q=Brandschutz', at(open))).toBe('/app/search?q=Brandschutz&back=%2Fapp%2Foffice-shelf')
  })

  it('never points back at the search page itself or off the app', () => {
    expect(searchPageBack(new URLSearchParams('back=%2Fapp%2Fchat'))).toBe('/app/chat')
    expect(searchPageBack(new URLSearchParams('back=%2Fapp%2Fsearch%3Fq%3Dx'))).toBeNull()
    expect(searchPageBack(new URLSearchParams('back=https%3A%2F%2Fevil.test'))).toBeNull()
    expect(searchPageBack(new URLSearchParams(''))).toBeNull()
  })
})
