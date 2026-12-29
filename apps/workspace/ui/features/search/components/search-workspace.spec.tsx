import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import { render, screen, waitFor, within } from '@/test-utils'
import { server } from '@/mocks/server'
import { I18nProvider } from '@/i18n'
import type { SearchBody, SearchResponse } from '@/lib/search/search-wire'
import { SEARCH_FIXTURE_RESPONSE, SEARCH_FIXTURE_SAVED } from '@/app/dev/_fixtures/search'
import { searchFixtureAnswer } from '@/app/dev/_fixtures/search-answer'
import { EMPTY_SEARCH_STATE, type SearchUrlState } from '../lib/search-url'
import { sectionView } from '../lib/sections'
import { SearchWorkspace } from './search-workspace'
import { SearchWorkspaceView } from './search-workspace-view'

let currentSearch = ''
const routerPush = vi.fn((href: string) => {
  currentSearch = href.split('?')[1] ?? ''
})
const routerReplace = vi.fn((href: string) => {
  currentSearch = href.split('?')[1] ?? ''
})
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace, refresh: vi.fn() }),
  usePathname: () => '/app/search',
  useSearchParams: () => new URLSearchParams(currentSearch),
}))

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

const PROJECT = '0b6f0c1e-3a55-4c0e-9a1d-7f2b5d0e1a01'

function german(ui: ReactElement): ReturnType<typeof render> {
  return render(
    <I18nProvider initialLocale="de">
      {ui}
    </I18nProvider>
  )
}

const SECTIONS = {
  document: sectionView(SEARCH_FIXTURE_RESPONSE.sections.document!),
  annotation: sectionView(SEARCH_FIXTURE_RESPONSE.sections.annotation!),
  conversation: sectionView(SEARCH_FIXTURE_RESPONSE.sections.conversation!),
}

function Harness({ initial, onChange }: { initial: SearchUrlState; onChange: (next: SearchUrlState) => void }): ReactElement {
  const [state, setState] = useState(initial)
  return (
    <SearchWorkspaceView
      surface={{ kind: 'office' }}
      state={state}
      onStateChange={(next) => {
        setState(next)
        onChange(next)
      }}
      fieldValue={state.text}
      onFieldChange={() => {}}
      response={SEARCH_FIXTURE_RESPONSE}
      sections={SECTIONS}
      loading={false}
      failed={false}
      onRetry={() => {}}
      onLoadMore={() => {}}
    />
  )
}

const atPassage = (base: string, page: number, passage: string): string =>
  `${base}&${new URLSearchParams({ page: String(page), highlight: passage }).toString()}`
const CONCEPT_AT_PASSAGE = atPassage(
  `/app/projects/${PROJECT}/files?doc=d0000000-0000-4000-8000-000000000001`,
  7,
  'Die Fluchtweglänge beträgt max. 40 m bis zum nächsten gesicherten Stiegenhaus (GK 4, OIB-RL 2, Pkt. 5.1.1)'
)

describe('SearchWorkspaceView', () => {
  it('shows each kind with where it lives, and a document’s passage with its page', () => {
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg GK 4' }} onChange={() => {}} />)
    const concept = screen.getByTestId('search-hit-document-d0000000-0000-4000-8000-000000000001')
    expect(concept).toHaveTextContent('Brandschutzkonzept Wohnhaus Seestadt J7')
    expect(concept).toHaveTextContent('Wohnhaus Seestadt Baufeld J7Ordner Brandschutz·Brandschutzkonzept')
    expect(concept).toHaveTextContent('S. 7')
    expect(within(concept).queryByTestId('search-matched-on')).toBeNull()
    const earlier = screen.getByTestId('search-hit-document-d0000000-0000-4000-8000-000000000003')
    expect(within(earlier).getByTestId('search-matched-on')).toHaveTextContent(/^Gefunden in Zusammenfassung$/)
    expect(within(concept).getAllByText('Fluchtweg', { selector: 'mark' }).length).toBeGreaterThan(0)
    expect(concept).toHaveAttribute('href', CONCEPT_AT_PASSAGE)
    expect(screen.getByTestId('search-hit-document-d0000000-0000-4000-8000-000000000006')).toHaveAttribute(
      'href',
      atPassage('/app/office-shelf?doc=d0000000-0000-4000-8000-000000000006', 9, 'Die Fluchtweglänge darf 40 m nicht überschreiten')
    )
    expect(screen.getByTestId('search-hit-annotation-a0000000-0000-4000-8000-000000000001')).toHaveAttribute(
      'href',
      `/app/projects/${PROJECT}/files?doc=d0000000-0000-4000-8000-000000000002&review=1&mark=a0000000-0000-4000-8000-000000000001`
    )
    expect(screen.getByTestId('search-section-conversation')).toHaveTextContent('Fluchtweglängen nach OIB-RL 2 für GK 4')
    expect(screen.getByTestId('search-status')).toHaveTextContent(/Treffer · eine Ablage wird noch für die Suche vorbereitet$/)
  })

  it('shows the kinds a document filter cannot narrow as not searched, and why, rather than unfiltered rows', () => {
    const state: SearchUrlState = {
      ...EMPTY_SEARCH_STATE,
      text: 'Fluchtweg GK 4',
      filters: { documentTypes: ['submission_drawing'], planNumber: 'EP-0' },
    }
    const answer = searchFixtureAnswer(state)
    const sections = Object.fromEntries(Object.entries(answer.sections).map(([kind, section]) => [kind, sectionView(section!)]))
    german(
      <SearchWorkspaceView
        surface={{ kind: 'office' }}
        state={state}
        onStateChange={() => {}}
        fieldValue={state.text}
        onFieldChange={() => {}}
        response={answer}
        sections={sections}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
      />
    )
    for (const kind of ['decision', 'folder', 'project', 'conversation']) {
      expect(screen.getByTestId(`search-kind-${kind}`)).toBeDisabled()
      expect(screen.getByTestId(`search-kind-${kind}`)).toHaveAttribute(
        'title',
        'Die Filter gelten für Dokumente und ihre Anmerkungen. Entscheidungen, Ordner, Projekte und Chats werden so lange nicht durchsucht.'
      )
    }
    expect(screen.getByTestId('search-kind-annotation')).toBeEnabled()
    expect(screen.getByTestId('search-note-set-aside')).toHaveTextContent(
      'Die Filter gelten für Dokumente und ihre Anmerkungen. Entscheidungen, Ordner, Projekte und Chats werden so lange nicht durchsucht.'
    )
    expect(screen.getAllByTestId(/^search-hit-annotation-/)).toHaveLength(1)
    expect(searchFixtureAnswer({ ...state, filters: { documentTypes: ['fire_safety_concept'] } }).sections.annotation?.hits).toEqual([])
    expect(screen.queryByTestId(/^search-hit-folder-/)).toBeNull()
    expect(screen.queryByTestId(/^search-hit-conversation-/)).toBeNull()
  })

  it('says what the shelf still being read costs where a filter set depends on what it holds, in the same short clause', () => {
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg', filters: { documentTypes: ['submission_drawing'] } }} onChange={() => {}} />)
    expect(screen.getByTestId('search-status')).toHaveTextContent('eine Ablage wird noch vorbereitet, die Filter finden dort noch nicht alles')
  })

  it('leads the rail with Plannummer, Index and the current Fassung, always open', async () => {
    const onChange = vi.fn()
    german(<Harness initial={EMPTY_SEARCH_STATE} onChange={onChange} />)
    const rail = screen.getByTestId('search-rail')
    const groups = within(rail).getAllByRole('heading', { level: 3 })
    expect(groups[0]).toHaveTextContent('Plannummer und Fassung')
    const key = screen.getByTestId('search-key-filters')
    expect(within(key).queryByRole('button', { name: /Plannummer und Fassung/ })).toBeNull()
    await userEvent.type(within(key).getByTestId('filter-plan-number'), 'EP-0{Enter}')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { planNumber: 'EP-0', currentOnly: true } }))
    await userEvent.click(within(key).getByTestId('filter-current'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { planNumber: 'EP-0' } }))
  })

  it('gives each filter one control: the counted ones in their group, a party’s name typed inside Beteiligte', async () => {
    const onChange = vi.fn()
    german(<Harness initial={EMPTY_SEARCH_STATE} onChange={onChange} />)
    const rail = screen.getByTestId('search-rail')
    expect(within(rail).queryByTestId('filter-cites')).toBeNull()
    expect(within(rail).queryByTestId('filter-file-type')).toBeNull()
    expect(within(rail).queryByTestId('filter-party-role')).toBeNull()
    expect(within(screen.getByTestId('search-facet-cites')).getByTestId('search-facet-cites-more')).toBeInTheDocument()
    const parties = screen.getByTestId('search-facet-partyRole')
    await userEvent.type(within(parties).getByTestId('filter-party-name'), 'Haas{Enter}')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { currentOnly: true, parties: [{ name: 'Haas' }] } }))
    expect(within(parties).getByTestId('filter-party-name')).toHaveValue('')
  })

  it('marks a replaced Fassung on its name in the register, and spends no default column on „Gelesen“', () => {
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, view: 'register' }} onChange={() => {}} />)
    const register = screen.getByTestId('search-register')
    expect(within(register).queryByRole('button', { name: 'Nach Status sortieren' })).toBeNull()
    expect(register).not.toHaveTextContent('Gelesen')
    const replaced = screen.getByTestId('search-register-row-d0000000-0000-4000-8000-000000000003')
    expect(within(replaced).getByTestId('superseded-mark')).toBeInTheDocument()
  })

  it('offers the ways out of an empty answer while shelves are read: archived, and the whole office from a project', () => {
    const empty = { ...SEARCH_FIXTURE_RESPONSE, sections: { document: { hits: [], total: 0, totalIsLowerBound: false, nextCursor: null } }, building: ['p1', 'p2'] }
    german(
      <SearchWorkspaceView
        surface={{ kind: 'project', projectId: PROJECT }}
        state={{ ...EMPTY_SEARCH_STATE, text: 'Stiege', kinds: ['document'] }}
        onStateChange={() => {}}
        fieldValue="Stiege"
        onFieldChange={() => {}}
        response={empty}
        sections={{ document: sectionView(empty.sections.document) }}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
      />
    )
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Noch nichts gefunden')
    expect(screen.getByTestId('search-empty')).toHaveTextContent('2 Ablagen werden noch für die Suche vorbereitet, dort können noch Treffer dazukommen.')
    expect(screen.getByTestId('search-empty-archived')).toHaveTextContent('Archivierte einschließen')
    expect(screen.getByTestId('search-empty-all-kinds')).toHaveTextContent('Alles zeigen')
    expect(screen.getByTestId('search-empty-office')).toHaveAttribute('href', '/app/search?q=Stiege&kind=document')
  })

  it.each([
    ['office', 'Aufzug', true, 'Andere Begriffe versuchen oder nur den Anfang der Plannummer: „EP“ findet EP-03 und EP-05.'],
    ['office', 'Aufzug', false, 'Ein anderes Wort versuchen.'],
    ['office', 'Aufzug Schacht', false, 'Weniger Wörter versuchen.'],
    ['project', 'Aufzug', false, 'Ein anderes Wort versuchen oder im ganzen Büro suchen.'],
    ['project', 'Aufzug Schacht', false, 'Weniger Wörter versuchen oder im ganzen Büro suchen.'],
  ] as const)('with nothing found in the %s for „%s“ and plan numbers known: %s, the tip fits', (kind, text, planNumbersKnown, tip) => {
    const section = { hits: [], total: 0, totalIsLowerBound: false, nextCursor: null }
    german(
      <SearchWorkspaceView
        surface={kind === 'office' ? { kind } : { kind, projectId: PROJECT }}
        state={{ ...EMPTY_SEARCH_STATE, text }}
        onStateChange={() => {}}
        fieldValue={text}
        onFieldChange={() => {}}
        response={{ ...SEARCH_FIXTURE_RESPONSE, building: [], stillReading: 0, understood: undefined, sections: { document: section }, planNumbersKnown }}
        sections={{ document: sectionView(section) }}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
      />
    )
    expect(screen.getByText(tip)).toBeInTheDocument()
  })

  it('tells a search inside documents that is not answering from one that found nothing, and asks again', async () => {
    const onRetry = vi.fn()
    const view = (hits: boolean, contentFailed: boolean): ReactElement => {
      const section = { ...SEARCH_FIXTURE_RESPONSE.sections.document!, ...(hits ? {} : { hits: [], total: 0 }), totalIsLowerBound: contentFailed }
      return (
        <SearchWorkspaceView
          surface={{ kind: 'office' }}
          state={{ ...EMPTY_SEARCH_STATE, text: 'Aufzug' }}
          onStateChange={() => {}}
          fieldValue="Aufzug"
          onFieldChange={() => {}}
          response={{ ...SEARCH_FIXTURE_RESPONSE, building: [], stillReading: 0, sections: { document: section }, contentPartial: contentFailed, contentFailed }}
          sections={{ document: sectionView(section) }}
          loading={false}
          failed={false}
          onRetry={onRetry}
          onLoadMore={() => {}}
        />
      )
    }
    const down = german(view(false, true))
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Die Suche im Inhalt antwortet gerade nicht')
    expect(screen.getByTestId('search-empty')).not.toHaveTextContent('Nichts gefunden')
    expect(screen.queryByText(/mindestens 0/)).not.toBeInTheDocument()
    expect(screen.getByTestId('search-kind-document')).toHaveTextContent(/^Dokumente$/)
    await userEvent.click(screen.getByTestId('search-empty-retry'))
    down.unmount()
    const names = german(view(true, true))
    expect(screen.getByTestId('search-note-content-failed')).toHaveTextContent('Gezeigt wird nur, was nach Namen und Angaben passt.')
    await userEvent.click(screen.getByTestId('search-content-retry'))
    expect(onRetry).toHaveBeenCalledTimes(2)
    names.unmount()
    german(view(false, false))
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Nichts gefunden')
    expect(screen.queryByTestId('search-empty-retry')).not.toBeInTheDocument()
  })

  it('says which project comes first, takes that off on request, and says nothing where another order rules', async () => {
    const onChange = vi.fn()
    const view = (state: Partial<SearchUrlState>): ReactElement => (
      <SearchWorkspaceView
        surface={{ kind: 'office' }}
        state={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg', nearProjectId: PROJECT, ...state }}
        onStateChange={onChange}
        fieldValue="Fluchtweg"
        onFieldChange={() => {}}
        response={{ ...SEARCH_FIXTURE_RESPONSE, facets: { project: [{ value: PROJECT, label: 'Wohnhaus Seestadt', count: 3 }] } }}
        sections={{ document: sectionView(SEARCH_FIXTURE_RESPONSE.sections.document!) }}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
      />
    )
    const near = german(view({}))
    expect(screen.getByTestId('search-note-near')).toHaveTextContent('Bei gleich guten Treffern steht „Wohnhaus Seestadt“ zuerst.')
    await userEvent.click(screen.getByTestId('search-near-off'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Fluchtweg', nearProjectId: null }))
    near.unmount()
    german(view({ sort: 'name' }))
    expect(screen.queryByTestId('search-note-near')).not.toBeInTheDocument()
  })

  it('says what a Fassung changed against the one it replaced, in the dossier’s words', () => {
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg GK 4' }} onChange={() => {}} />)
    const indexC = screen.getByTestId('search-hit-document-d0000000-0000-4000-8000-000000000002')
    expect(within(indexC).getByTestId('search-changed-facts')).toHaveTextContent(
      'Gegenüber der Vorfassung: Fluchtweglänge 38,50 m → 42,10 m · Oberirdische Geschosse 4 → 5'
    )
    const unchanged = screen.getByTestId('search-hit-document-d0000000-0000-4000-8000-000000000001')
    expect(within(unchanged).queryByTestId('search-changed-facts')).toBeNull()
  })

  it('counts the changed facts as a facet, and says under the facets how many documents the counts cannot tell apart yet', async () => {
    const onChange = vi.fn()
    german(<Harness initial={EMPTY_SEARCH_STATE} onChange={onChange} />)
    expect(screen.getByTestId('search-facets-without-details')).toHaveTextContent('Bei 3 Dokumenten sind Dokumentart, Beteiligte und Verweise noch nicht erfasst.')
    const facet = screen.getByTestId('search-facet-changedFact')
    expect(facet).toHaveTextContent('Geänderte Angaben')
    await userEvent.click(within(facet).getByTestId('search-facet-changedFact-escape_route_length'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { currentOnly: true, changedFacts: ['escape_route_length'] } }))
  })

  it('walks the results with the arrow keys, opens one with Enter and clears the words with Escape', async () => {
    const onField = vi.fn()
    routerPush.mockClear()
    german(
      <SearchWorkspaceView
        surface={{ kind: 'office' }}
        state={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg' }}
        onStateChange={() => {}}
        fieldValue="Fluchtweg"
        onFieldChange={onField}
        response={SEARCH_FIXTURE_RESPONSE}
        sections={SECTIONS}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
      />
    )
    const field = screen.getByRole('combobox', { name: 'Suchen' })
    await userEvent.click(field)
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    const second = screen.getByTestId('search-hit-document-d0000000-0000-4000-8000-000000000002').closest('[role="row"]')!
    expect(second).toHaveAttribute('aria-selected', 'true')
    expect(field).toHaveFocus()
    expect(field).toHaveAttribute('aria-activedescendant', second.id)
    await userEvent.keyboard('{ArrowUp}{Enter}')
    expect(routerPush).toHaveBeenCalledWith(CONCEPT_AT_PASSAGE)
    await userEvent.keyboard('{Escape}')
    expect(onField).toHaveBeenCalledWith('')
  })

  it('is a combobox over one grid per kind, each hit a row with a stable id, its link and its menu in cells of their own', () => {
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg' }} onChange={() => {}} />)
    const field = screen.getByRole('combobox', { name: 'Suchen' })
    expect(field).toHaveAttribute('aria-autocomplete', 'list')
    expect(field).toHaveAttribute('aria-expanded', 'true')
    expect(field).not.toHaveAttribute('aria-activedescendant')
    const lists = screen.getAllByRole('grid')
    expect(lists.map((list) => list.getAttribute('aria-label'))).toEqual(['Dokumente', 'Anmerkungen', 'Chats'])
    expect(field.getAttribute('aria-controls')?.split(' ')).toEqual(lists.map((list) => list.id))
    const options = within(lists[0]).getAllByRole('row')
    expect(options[0]).toHaveAttribute('aria-selected', 'false')
    expect(options[0].id).not.toBe('')
    expect(new Set(screen.getAllByRole('row').map((option) => option.id)).size).toBe(screen.getAllByRole('row').length)
    for (const control of lists.flatMap((list) => [...list.querySelectorAll('a, button')])) expect(control.closest('[role="gridcell"]')).not.toBeNull()
  })

  it('in the register, the combobox controls the table and names the active row', async () => {
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, view: 'register' }} onChange={() => {}} />)
    const field = screen.getByRole('combobox', { name: 'Suchen' })
    const register = screen.getByTestId('search-register')
    expect(field).toHaveAttribute('aria-controls', register.id)
    await userEvent.click(field)
    await userEvent.keyboard('{ArrowDown}')
    const row = screen.getByTestId('search-register-row-d0000000-0000-4000-8000-000000000001')
    expect(row).toHaveAttribute('aria-selected', 'true')
    expect(field).toHaveAttribute('aria-activedescendant', row.id)
  })

  it('says older revisions were left out and shows them on request, also when nothing else matched', async () => {
    const onChange = vi.fn()
    const view = (hits: boolean): ReactElement => {
      const section = { ...SEARCH_FIXTURE_RESPONSE.sections.document!, ...(hits ? {} : { hits: [], total: 0 }), olderHidden: true }
      return (
        <SearchWorkspaceView
          surface={{ kind: 'office' }}
          state={{ ...EMPTY_SEARCH_STATE, text: 'EP-03' }}
          onStateChange={onChange}
          fieldValue="EP-03"
          onFieldChange={() => {}}
          response={{ ...SEARCH_FIXTURE_RESPONSE, building: [], sections: { document: section } }}
          sections={{ document: sectionView(section) }}
          loading={false}
          failed={false}
          onRetry={() => {}}
          onLoadMore={() => {}}
        />
      )
    }
    const first = german(view(true))
    expect(screen.getByTestId('search-note-older')).toHaveTextContent('Ältere Fassungen passen auch und sind ausgeblendet.')
    await userEvent.click(screen.getByTestId('search-show-older'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'EP-03', filters: {} }))
    first.unmount()
    german(view(false))
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Nur eine ältere, bereits ersetzte Fassung passt.')
    await userEvent.click(screen.getByTestId('search-empty-older'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {} }))
  })

  it('with nothing found, offers the spelling that finds something and says files are still being read; with hits, says it beside the count', async () => {
    const onChange = vi.fn()
    const view = (hits: boolean): ReactElement => {
      const section = { ...SEARCH_FIXTURE_RESPONSE.sections.document!, ...(hits ? {} : { hits: [], total: 0 }) }
      return (
        <SearchWorkspaceView
          surface={{ kind: 'office' }}
          state={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtwge' }}
          onStateChange={onChange}
          fieldValue="Fluchtwge"
          onFieldChange={() => {}}
          response={{ ...SEARCH_FIXTURE_RESPONSE, building: [], stillReading: 1, sections: { document: section }, ...(hits ? {} : { suggestion: 'Fluchtweg' }) }}
          sections={{ document: sectionView(section) }}
          loading={false}
          failed={false}
          onRetry={() => {}}
          onLoadMore={() => {}}
        />
      )
    }
    const empty = german(view(false))
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Noch nichts gefunden')
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Meinten Sie „Fluchtweg“? Eine Datei wird noch gelesen. Ihr Inhalt ist auffindbar, sobald sie fertig ist.')
    await userEvent.click(screen.getByRole('button', { name: 'Nach „Fluchtweg“ suchen' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Fluchtweg' }))
    empty.unmount()
    german(view(true))
    expect(screen.getByTestId('search-status')).toHaveTextContent(/Treffer · eine Datei wird noch gelesen$/)
  })

  it('shows the further filters together with the values above them, and without those when the search failed', () => {
    const view = (props: { response: SearchResponse | null; loading: boolean; failed: boolean }): ReactElement => (
      <SearchWorkspaceView
        surface={{ kind: 'office' }}
        state={{ ...EMPTY_SEARCH_STATE, text: 'Fluchtweg' }}
        onStateChange={() => {}}
        fieldValue="Fluchtweg"
        onFieldChange={() => {}}
        sections={{}}
        onRetry={() => {}}
        onLoadMore={() => {}}
        {...props}
      />
    )
    const further = () => screen.queryByRole('button', { name: 'Weitere Filter' })
    const { unmount } = german(view({ response: null, loading: true, failed: false }))
    expect(further()).toBeNull()
    unmount()
    const answered = german(view({ response: SEARCH_FIXTURE_RESPONSE, loading: false, failed: false }))
    expect(further()).toBeInTheDocument()
    answered.unmount()
    german(view({ response: null, loading: false, failed: true }))
    expect(further()).toBeInTheDocument()
  })

  it('offers to clear the filters when they exclude everything, and keeps the words on a failed search', async () => {
    const onChange = vi.fn()
    const empty = { ...SEARCH_FIXTURE_RESPONSE, sections: { document: { hits: [], total: 0, totalIsLowerBound: false, nextCursor: null } } }
    const { rerender } = german(
      <SearchWorkspaceView
        surface={{ kind: 'office' }}
        state={{ ...EMPTY_SEARCH_STATE, text: 'x', filters: { planNumber: 'EP' } }}
        onStateChange={onChange}
        fieldValue="x"
        onFieldChange={() => {}}
        response={empty}
        sections={{ document: sectionView(empty.sections.document) }}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
      />
    )
    expect(screen.getByTestId('search-empty')).toHaveTextContent('Eine Ablage wird noch für die Suche vorbereitet')
    await userEvent.click(screen.getByTestId('search-empty-clear'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'x', filters: { currentOnly: true } }))
    const onRetry = vi.fn()
    rerender(
      <I18nProvider initialLocale="de">
        <SearchWorkspaceView
          surface={{ kind: 'office' }}
          state={EMPTY_SEARCH_STATE}
          onStateChange={onChange}
          fieldValue=""
          onFieldChange={() => {}}
          response={null}
          sections={{}}
          loading={false}
          failed
          onRetry={onRetry}
          onLoadMore={() => {}}
        />
      </I18nProvider>
    )
    expect(screen.getByText('Begriffe und Filter bleiben erhalten. Bitte gleich noch einmal versuchen.')).toBeInTheDocument()
  })

  it('names the document types in the dossier’s words and toggles one with a click', async () => {
    const onChange = vi.fn()
    german(<Harness initial={EMPTY_SEARCH_STATE} onChange={onChange} />)
    const permit = screen.getByTestId('search-facet-documentType-submission_drawing')
    expect(permit).toHaveTextContent('Einreichplan')
    expect(permit).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(permit)
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { currentOnly: true, documentTypes: ['submission_drawing'] } }))
    expect(screen.getByTestId('search-facet-documentType-submission_drawing')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('search-rail').compareDocumentPosition(screen.getByTestId('search-active-filters')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(within(screen.getByTestId('search-active-filters')).getByRole('button', { name: /Einreichplan/ }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { currentOnly: true } }))
  })

  it('sorts the register by the header clicked, and flips it on a second click', async () => {
    const onChange = vi.fn()
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, view: 'register' }} onChange={onChange} />)
    const register = screen.getByTestId('search-register')
    expect(within(register).getAllByRole('row')).toHaveLength(1 + SEARCH_FIXTURE_RESPONSE.sections.document!.hits.length)

    await userEvent.click(within(register).getByRole('button', { name: 'Nach Plannummer sortieren' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'plan_number', dir: 'desc' }))
    await userEvent.click(within(register).getByRole('button', { name: 'Nach Plannummer sortieren' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'plan_number', dir: 'asc' }))
    await userEvent.click(within(register).getByRole('button', { name: 'Nach Maßstab sortieren' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'scale', dir: 'asc' }))
    await userEvent.click(within(register).getByRole('button', { name: 'Nach Verfasser sortieren' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'author', dir: 'asc' }))
    expect(within(register).queryByRole('button', { name: 'Nach Ordner sortieren' })).toBeNull()
    expect(within(register).getByText('Ersetzt')).toBeInTheDocument()
  })

  it('shows „Nur aktuelle Fassung“ above the register, and switches it off into the URL state', async () => {
    const onChange = vi.fn()
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, view: 'register', filters: { currentOnly: true } }} onChange={onChange} />)
    const toggle = screen.getByRole('switch', { name: 'Nur aktuelle Fassung' })
    expect(toggle).toBeChecked()
    expect(screen.queryByTestId('filter-current')).toBeNull()
    await userEvent.click(toggle)
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {} }))
  })

  it('adds a column from the column menu, in its place', async () => {
    const onChange = vi.fn()
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, view: 'register' }} onChange={onChange} />)
    await userEvent.click(screen.getByTestId('search-register-columns'))
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Ordner' }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ columns: ['planNumber', 'planIndex', 'title', 'planDate', 'scale', 'documentType', 'author', 'project', 'folder'] })
    )
    expect(screen.getByRole('menuitemcheckbox', { name: 'Ordner' })).toBeChecked()
    expect(screen.getByTestId('search-register-columns-reset')).toHaveAttribute('data-inset', 'true')
    await userEvent.keyboard('{Escape}')
    expect(within(screen.getByTestId('search-register')).getByRole('button', { name: 'Nach Ordner sortieren' })).toBeInTheDocument()
  })
})

describe('the chips of people and references', () => {
  const chips = (state: Partial<SearchUrlState>, facets: SearchResponse['facets'], currentUserId?: string): string[] => {
    german(
      <SearchWorkspaceView
        surface={{ kind: 'office' }}
        state={{ ...EMPTY_SEARCH_STATE, ...state }}
        onStateChange={() => {}}
        fieldValue=""
        onFieldChange={() => {}}
        response={{ ...SEARCH_FIXTURE_RESPONSE, facets }}
        sections={SECTIONS}
        loading={false}
        failed={false}
        onRetry={() => {}}
        onLoadMore={() => {}}
        currentUserId={currentUserId}
      />
    )
    return screen.getAllByRole('button', { name: /^Filter entfernen: / }).map((button) => button.getAttribute('aria-label')?.replace('Filter entfernen: ', '') ?? '')
  }

  it('name the colleague as the filter list does, oneself without a name, and never a raw id', () => {
    const uploader = [{ value: 'user_max', label: 'Max Gruber', count: 3 }]
    expect(chips({ filters: { currentOnly: true, uploadedBy: ['user_max', 'user_lena', 'user_gone'] } }, { uploader }, 'user_lena')).toEqual([
      'Hochgeladen von: Max Gruber',
      'Hochgeladen von: mir',
      'Hochgeladen von: …',
    ])
  })

  it('show a reference as the filter list writes it, and one typed by hand as it was typed', () => {
    expect(chips({ filters: { currentOnly: true, cites: ['norm:önorm b 1600', 'EN 1992-1-1: 2015'] } }, {})).toEqual([
      'Verweist auf: önorm b 1600',
      'Verweist auf: EN 1992-1-1: 2015',
    ])
  })
})

describe('a search over several kinds', () => {
  const FILES: SearchUrlState = { ...EMPTY_SEARCH_STATE, kinds: ['document', 'annotation', 'folder'] }

  it('marks none of the kinds, names them in a chip, and goes back to all of them', async () => {
    const onChange = vi.fn()
    german(<Harness initial={FILES} onChange={onChange} />)
    const strip = screen.getByTestId('search-kind')
    for (const choice of within(strip).getAllByRole('radio')) expect(choice).not.toBeChecked()
    expect(screen.getByText('Zeigen: Dokumente, Anmerkungen und Ordner')).toBeInTheDocument()

    await userEvent.click(within(strip).getByRole('radio', { name: 'Alles' }))
    expect(onChange).toHaveBeenLastCalledWith(EMPTY_SEARCH_STATE)
    expect(within(strip).getByRole('radio', { name: 'Alles' })).toBeChecked()
  })
})

describe('SearchWorkspace', () => {
  let asked: Array<{ query: string; body: SearchBody }>

  beforeEach(() => {
    asked = []
    routerPush.mockClear()
    routerReplace.mockClear()
    server.use(
      http.post('*/api/search', async ({ request }) => {
        asked.push({ query: new URL(request.url).search, body: (await request.json()) as SearchBody })
        return HttpResponse.json(SEARCH_FIXTURE_RESPONSE)
      }),
      http.get('*/api/search/saved', () => HttpResponse.json({ savedSearches: SEARCH_FIXTURE_SAVED }))
    )
  })

  it('asks the question the URL names, at the surface’s scope', async () => {
    currentSearch = 'q=Fluchtweg&type=submission_drawing&current=1&view=register&sort=plan_number&dir=asc&folder=f1'
    german(<SearchWorkspace surface={{ kind: 'project', projectId: PROJECT, folderId: '5d1a2c3b-1111-4a2b-8c3d-000000000001' }} />)
    await waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0].query).toBe(`?scope=project&projectId=${PROJECT}&folderId=5d1a2c3b-1111-4a2b-8c3d-000000000001`)
    expect(asked[0].body).toEqual({
      text: 'Fluchtweg',
      kinds: ['document'],
      filters: { documentTypes: ['submission_drawing'], currentOnly: true },
      sort: 'plan_number',
      dir: 'asc',
      limit: 100,
      facets: true,
    })
  })

  it('writes the words to the URL once the reader stops typing, and keeps the shelf’s own parameters', async () => {
    currentSearch = 'folder=f1'
    german(<SearchWorkspace surface={{ kind: 'office' }} />)
    await waitFor(() => expect(asked).toHaveLength(1))
    await userEvent.type(screen.getByRole('combobox', { name: 'Suchen' }), 'EP-03')
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith('/app/search?folder=f1&q=EP-03', { scroll: false }))
    expect(routerReplace).toHaveBeenCalledTimes(1)
  })

  it('applies a saved search as the search it saved', async () => {
    currentSearch = ''
    german(<SearchWorkspace surface={{ kind: 'office' }} />)
    await userEvent.click(screen.getByTestId('saved-searches'))
    const rows = await screen.findAllByTestId('saved-search-apply')
    await userEvent.click(rows[0])
    expect(routerPush).toHaveBeenCalledWith(
      `/app/search?view=register&sort=plan_number&dir=asc&project=${PROJECT}&type=submission_drawing`,
      { scroll: false }
    )
  })

  it('opens a search saved on a shelf there, not across the office', async () => {
    currentSearch = ''
    const onShelf = { ...SEARCH_FIXTURE_SAVED[1], scope: { scope: 'office_shelf' as const }, query: { text: 'Statik', filters: { currentOnly: true } } }
    server.use(http.get('*/api/search/saved', () => HttpResponse.json({ savedSearches: [onShelf], nextCursor: null })))
    german(<SearchWorkspace surface={{ kind: 'office' }} />)
    await userEvent.click(screen.getByTestId('saved-searches'))
    await userEvent.click(await screen.findByTestId('saved-search-apply'))
    expect(routerPush).toHaveBeenCalledWith('/app/office-shelf?q=Statik&mode=search')
  })
})

describe('SearchWorkspaceView on a phone', () => {
  beforeEach(() => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query !== '(pointer: coarse)',
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it('keeps the rail out of the page and opens it as a sheet, with the answer’s size and „Alle entfernen“ at the thumb', async () => {
    const onChange = vi.fn()
    german(<Harness initial={{ ...EMPTY_SEARCH_STATE, filters: { planNumber: 'EP' } }} onChange={onChange} />)
    expect(screen.getByRole('combobox', { name: 'Suchen' })).toHaveAttribute('placeholder', 'Suchen …')
    expect(screen.queryByTestId('search-rail')).toBeNull()

    await userEvent.click(screen.getByTestId('search-rail-toggle'))
    const sheet = await screen.findByRole('dialog', { name: 'Filter' })
    expect(within(sheet).getByTestId('search-key-filters')).toBeInTheDocument()
    expect(within(sheet).getByTestId('search-sheet-show')).toHaveTextContent('16 Treffer zeigen')
    await userEvent.click(within(sheet).getByTestId('search-sheet-clear'))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { currentOnly: true } }))
    expect(within(sheet).getByTestId('search-sheet-clear')).toBeDisabled()
    await userEvent.click(within(sheet).getByTestId('search-sheet-show'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull())
  })
})
