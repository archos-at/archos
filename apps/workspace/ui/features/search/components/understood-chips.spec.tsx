import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

import { fireEvent, render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import type { DocumentHit, SearchUnderstood } from '@/lib/search/search-wire'
import { SearchResultList } from './search-result-list'
import { UnderstoodChips, understoodNone } from './understood-chips'

const inGerman = (ui: ReactElement) =>
  render(
    <I18nProvider initialLocale="de">
      {ui}
    </I18nProvider>
  )

const t = (key: string, values: Record<string, string | number> = {}): string =>
  `${key}(${Object.entries(values)
    .map(([name, value]) => `${name}=${value}`)
    .join(',')})`

describe('UnderstoodChips', () => {
  const understood: SearchUnderstood = {
    parts: [
      { kind: 'fileType', token: '*.ifc', value: 'ifc' },
      { kind: 'uploader', token: 'von Thomas', value: 'Thomas Baumeister' },
    ],
    terms: ['Grundriss'],
  }

  it('names what the search read as syntax, and takes one token out of the query on its ×', () => {
    const onText = vi.fn()
    inGerman(<UnderstoodChips understood={understood} text="Grundriss *.ifc von Thomas" onText={onText} />)

    expect(screen.getByText('Dateityp IFC')).toBeInTheDocument()
    expect(screen.getByText('Hochgeladen von Thomas Baumeister')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '„von Thomas“ aus der Suche nehmen' }))
    expect(onText).toHaveBeenCalledWith('Grundriss *.ifc')
  })

  it('shows nothing when nothing was read as syntax', () => {
    const { container } = inGerman(<UnderstoodChips understood={{ parts: [], terms: ['Plan'] }} text="Plan" onText={vi.fn()} />)
    expect(container.querySelector('[data-testid="search-understood"]')).toBeNull()
  })
})

describe('understoodNone', () => {
  it('says plainly that no file of a type is there when the type was all that was asked', () => {
    const asked = { parts: [{ kind: 'fileType' as const, token: '*.ifc', value: 'ifc' }], terms: [] }
    expect(understoodNone(t, asked, false, 'de')).toBe('understood.noFileTypeOffice(type=IFC)')
    expect(understoodNone(t, asked, true, 'de')).toBe('understood.noFileTypeHere(type=IFC)')
  })

  it('lists the syntax it searched with when words were asked too, and is silent without syntax', () => {
    const asked = { parts: [{ kind: 'exclude' as const, token: '-Entwurf', value: 'Entwurf' }], terms: ['Plan'] }
    expect(understoodNone(t, asked, false, 'de')).toBe('understood.none(parts=understood.exclude(value=Entwurf))')
    expect(understoodNone(t, { parts: [], terms: ['Plan'] }, false, 'de')).toBeNull()
    expect(understoodNone(t, undefined, false, 'de')).toBeNull()
  })
})

describe('the similar-in-meaning hits', () => {
  const hit = (id: string, matchedOn: DocumentHit['matchedOn']): DocumentHit =>
    ({
      kind: 'document',
      id,
      name: `${id}.pdf`,
      filename: `${id}.pdf`,
      isPage: false,
      shelf: 'project',
      projectId: null,
      projectName: null,
      folderId: null,
      folderName: null,
      folderPath: '',
      status: 'completed',
      contentType: 'application/pdf',
      uploadedAt: '2026-12-01T10:00:00.000Z',
      uploadedBy: null,
      documentType: null,
      title: null,
      planNumber: null,
      planIndex: null,
      planDate: null,
      scale: null,
      documentDate: null,
      pageCount: null,
      pagesNotRead: null,
      superseded: false,
      changedFacts: [],
      municipality: null,
      author: null,
      matchedOn,
      passage: null,
    }) as DocumentHit

  it('stand under a divider after the hits that hold the words, and the count names both', () => {
    inGerman(
      <SearchResultList
        sections={{
          document: {
            hits: [hit('brandschutzkonzept', ['name']), hit('rettungswege', ['meaning'])],
            total: 2,
            totalIsLowerBound: false,
            nextCursor: null,
            similar: 1,
            loadingMore: false,
            loadMoreFailed: false,
          },
        }}
        onLoadMore={vi.fn()}
        text="Brandschutzkonzept"
        activeKey={null}
      />
    )
    const divider = screen.getByTestId('search-similar-divider')
    const rows = screen.getAllByTestId(/^search-hit-document-/)
    expect(rows[0].compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(rows[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('1 · 1 ähnlich')).toBeInTheDocument()
  })

  it('draw no divider when every hit is only similar', () => {
    inGerman(
      <SearchResultList
        sections={{
          document: { hits: [hit('a', ['meaning'])], total: 1, totalIsLowerBound: false, nextCursor: null, similar: 1, loadingMore: false, loadMoreFailed: false },
        }}
        onLoadMore={vi.fn()}
        text="x"
        activeKey={null}
      />
    )
    expect(screen.queryByTestId('search-similar-divider')).toBeNull()
  })
})
