import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { server } from '@/mocks/server'
import { I18nProvider } from '@/i18n'
import type { SearchBody, SearchResponse } from '@/lib/search/search-wire'
import { SEARCH_FIXTURE_RESPONSE } from '@/app/dev/_fixtures/search'
import type { FileItem } from '@/features/documents/file-types'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { PRODUCT_NAME } from '@/lib/brand'
import { askHref } from '@/shared/navigation/ask-href'
import { CadWayIn } from './cad-way-in'
import { useLayoutStore } from '@/features/layout/store'
import { useOfferNewPageInFiles, useOfferNewPageInOwnFiles, useOfferNewPageInProject, type NewPage } from '@/hooks/use-new-page-offer'
import { jumpTargets } from './shortcuts'
import { CommandPalette } from './command-palette'
import { useShellOverlays } from './shell-overlays'

const push = vi.fn()
let pathname = '/app/projects'
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => pathname,
}))
const signOut = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: { id: 'user_1' }, organizationId: 'org_1', signOut }) }))

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}

const PROJECT = '0b6f0c1e-3a55-4c0e-9a1d-7f2b5d0e1a01'
const CONCEPT = 'd0000000-0000-4000-8000-000000000001'

let asked: Array<{ query: string; body: SearchBody }> = []

function palette(): ReactElement {
  return (
    <I18nProvider initialLocale="de">
      <CommandPalette open onOpenChange={() => {}} authRequired />
    </I18nProvider>
  )
}

function inProject(): ReactElement {
  pathname = `/app/projects/${PROJECT}/files`
  return (
    <I18nProvider initialLocale="de">
      <CommandPalette open onOpenChange={() => {}} authRequired destinations={jumpTargets({ showAutomation: true, canAccessInbox: true })} projectId={PROJECT} />
    </I18nProvider>
  )
}

const optionNames = (): string[] => screen.getAllByRole('option').map((option) => option.querySelector('span')?.textContent ?? '')

const field = (): HTMLElement => screen.getByPlaceholderText(/./)

function typeWithoutPause(text: string): void {
  for (let end = 1; end <= text.length; end += 1) fireEvent.change(field(), { target: { value: text.slice(0, end) } })
}

function ofKinds(kinds: SearchBody['kinds']): typeof SEARCH_FIXTURE_RESPONSE {
  if (!kinds) return SEARCH_FIXTURE_RESPONSE
  const sections = Object.fromEntries(Object.entries(SEARCH_FIXTURE_RESPONSE.sections).filter(([kind]) => kinds.some((asked) => asked === kind)))
  return { ...SEARCH_FIXTURE_RESPONSE, sections }
}

describe('CommandPalette: the workspace search', () => {
  beforeEach(() => {
    asked = []
    push.mockClear()
    pathname = '/app/projects'
    window.localStorage.clear()
    server.use(
      http.post('*/api/search', async ({ request }) => {
        const body = (await request.json()) as SearchBody
        asked.push({ query: new URL(request.url).search, body })
        return HttpResponse.json(ofKinds(body.kinds))
      }),
    )
  })

  it('asks once typing pauses, for three hits of each kind without facet counts, across the office and the own shelf', async () => {
    render(palette())
    typeWithoutPause('Fluchtweg GK 4')
    await waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0]).toEqual({ query: '?scope=office_and_own', body: { text: 'Fluchtweg GK 4', limit: 3, facets: false, filters: { currentOnly: true } } })
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(asked).toHaveLength(1)
  })

  it('closes the drawer under it with the choice, not when it is only closed', async () => {
    useShellOverlays.setState({ menuOpen: true })
    const user = userEvent.setup()
    render(palette())
    await user.keyboard('{Escape}')
    expect(useShellOverlays.getState().menuOpen).toBe(true)
    await user.click(screen.getByRole('option', { name: /Alle Projekte/ }))
    expect(useShellOverlays.getState().menuOpen).toBe(false)
  })

  it('searches the whole office from inside a project too, and says so', async () => {
    render(inProject())
    expect(screen.getByTestId('palette-scope')).toHaveTextContent('im ganzen Büro, dieses Projekt bevorzugt')
    typeWithoutPause('EP-03')
    await waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0].query).toBe('?scope=office_and_own')
    expect(asked[0].body.nearProjectId).toBe(PROJECT)
  })

  it('shows a page of the own shelf as lying there, beside what the office has', async () => {
    const [first] = SEARCH_FIXTURE_RESPONSE.sections.document!.hits
    const own = { ...first, id: '7c1a2c3b-1111-4a2b-8c3d-000000000009', shelf: 'personal' as const, projectId: null, projectName: null, folderName: null }
    const document = { ...SEARCH_FIXTURE_RESPONSE.sections.document!, hits: [own, first] }
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: { document } })))
    render(palette())
    typeWithoutPause('Fluchtweg')
    expect(await screen.findByTestId(`palette-search-hit-document-${own.id}`)).toHaveTextContent('Meine Ablage')
    expect(screen.getByTestId(`palette-search-hit-document-${first.id}`)).not.toHaveTextContent('Meine Ablage')
  })

  it('narrows to one kind of thing: files, chats or projects', async () => {
    render(palette())
    expect(within(screen.getByTestId('palette-kinds')).getAllByRole('radio').map((kind) => kind.textContent)).toEqual([
      'Alles',
      'Dateien',
      'Chats',
      'Projekte',
    ])
    typeWithoutPause('Fluchtweg')
    await waitFor(() => expect(asked).toHaveLength(1))
    await userEvent.click(screen.getByTestId('palette-kind-chats'))
    await waitFor(() => expect(asked).toHaveLength(2))
    expect(asked[1].body).toEqual({ text: 'Fluchtweg', limit: 8, facets: false, kinds: ['conversation'], filters: { currentOnly: true } })
    await userEvent.click(screen.getByTestId('palette-kind-files'))
    await waitFor(() => expect(asked).toHaveLength(3))
    expect(asked[2].body).toEqual({ text: 'Fluchtweg', limit: 3, facets: false, kinds: ['document', 'annotation', 'folder'], filters: { currentOnly: true } })
  })

  it('groups the hits by kind, draws them as the search page does, and ends with all of them', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    const documents = await screen.findByTestId('palette-group-document')
    expect(within(documents).getByText('Dokumente')).toBeInTheDocument()
    expect(SEARCH_FIXTURE_RESPONSE.sections.document!.hits.length).toBeGreaterThan(3)
    expect(within(documents).getAllByRole('option')).toHaveLength(3)
    const concept = screen.getByTestId(`palette-search-hit-document-${CONCEPT}`)
    expect(concept).toHaveTextContent('Brandschutzkonzept Wohnhaus Seestadt J7')
    expect(concept).toHaveTextContent('S. 7')
    expect(screen.getByTestId('palette-scope-line')).toHaveTextContent('In Wohnhaus Seestadt Baufeld J7')
    expect(concept).not.toHaveTextContent('Wohnhaus Seestadt Baufeld J7')
    expect(within(concept).getAllByText('Fluchtweg', { selector: 'mark' }).length).toBeGreaterThan(0)
    expect(screen.getByTestId('palette-group-annotation')).toBeInTheDocument()
    expect(screen.getByTestId('palette-group-conversation')).toBeInTheDocument()

    const options = screen.getAllByRole('option')
    const all = screen.getByTestId('palette-workspace-search')
    expect(all).toHaveTextContent(/^Alle \d+ Treffer mit Filtern öffnen$/)
    const lastHit = options.findLastIndex((option) => option.dataset.testid?.startsWith('palette-search-hit-'))
    expect(options.indexOf(all)).toBe(lastHit + 1)
    expect(options[0]).toBe(concept)
  })

  it('holds an Enter pressed before the first answer, then opens the best hit', async () => {
    let answer: (() => void) | null = null
    server.use(
      http.post('*/api/search', async () => {
        await new Promise<void>((resolve) => {
          answer = resolve
        })
        return HttpResponse.json(SEARCH_FIXTURE_RESPONSE)
      })
    )
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await userEvent.keyboard('{Enter}')
    expect(push).not.toHaveBeenCalled()
    await waitFor(() => expect(answer).not.toBeNull())
    answer!()
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
    expect(push.mock.calls[0][0]).not.toMatch(/^\/app\/search/)
  })

  it('lets an arrow key take back a held Enter', async () => {
    let answer: (() => void) | null = null
    server.use(
      http.post('*/api/search', async () => {
        await new Promise<void>((resolve) => {
          answer = resolve
        })
        return HttpResponse.json(SEARCH_FIXTURE_RESPONSE)
      })
    )
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await userEvent.keyboard('{Enter}{ArrowDown}')
    await waitFor(() => expect(answer).not.toBeNull())
    answer!()
    await screen.findByTestId('palette-group-document')
    expect(push).not.toHaveBeenCalled()
  })

  it('holds an Enter on a refined question too, unless the reader moved to the row themselves', async () => {
    let slow = false
    let answer: (() => void) | null = null
    server.use(
      http.post('*/api/search', async () => {
        if (slow) {
          await new Promise<void>((resolve) => {
            answer = resolve
          })
        }
        return HttpResponse.json(SEARCH_FIXTURE_RESPONSE)
      })
    )
    render(palette())
    await userEvent.type(field(), 'Flucht')
    await screen.findByTestId('palette-group-document')
    slow = true
    await userEvent.type(field(), 'weg')
    await userEvent.keyboard('{Enter}')
    expect(push).not.toHaveBeenCalled()
    await waitFor(() => expect(answer).not.toBeNull())
    answer!()
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
  })

  it('opens the first hit on Enter, at the passage that was found', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    const concept = await screen.findByTestId(`palette-search-hit-document-${CONCEPT}`)
    await waitFor(() => expect(concept).toHaveAttribute('aria-selected', 'true'))
    await userEvent.keyboard('{Enter}')
    expect(push).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^/app/projects/${PROJECT}/files\\?doc=${CONCEPT}&page=7&highlight=`)))
  })

  it('opens every hit on the search page from the last search row', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId('palette-group-document')
    await userEvent.click(screen.getByTestId('palette-workspace-search'))
    expect(push).toHaveBeenCalledWith('/app/search?q=Fluchtweg')
  })

  it('takes along the page it was opened on, so the search page has a way back', async () => {
    window.history.pushState({}, '', '/app/projects/p1/chat?session=s1')
    try {
      render(palette())
      await userEvent.type(field(), 'Fluchtweg')
      await screen.findByTestId('palette-group-document')
      await userEvent.click(screen.getByTestId('palette-workspace-search'))
      expect(push).toHaveBeenCalledWith('/app/search?q=Fluchtweg&back=%2Fapp%2Fprojects%2Fp1%2Fchat%3Fsession%3Ds1')
    } finally {
      window.history.pushState({}, '', '/')
    }
  })

  it('opens every hit on the search page with Ctrl+Enter, from whichever row the arrows are on', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    const concept = await screen.findByTestId(`palette-search-hit-document-${CONCEPT}`)
    await waitFor(() => expect(concept).toHaveAttribute('aria-selected', 'true'))
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    expect(push).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith('/app/search?q=Fluchtweg')
  })

  it('keeps one height from the first letter on: waiting, answered and narrowed', async () => {
    const user = userEvent.setup()
    render(palette())
    const dialog = screen.getByRole('dialog')
    const list = screen.getByRole('listbox')
    const oneHeight = 'md:h-[min(calc(60dvh+8rem),40rem)]'
    expect(dialog).not.toHaveClass(oneHeight)
    expect(list).toHaveClass('md:max-h-[min(60dvh,32rem)]')

    await user.type(field(), 'F')
    expect(screen.getByTestId('palette-skeleton')).toBeInTheDocument()
    const heights = (): string[] => [dialog.className, list.className.replace(/\S*scroll-fade\S*/g, '').trim(), list.getAttribute('style') ?? '']
    const whileWaiting = heights()
    expect(dialog).toHaveClass(oneHeight)
    expect(list).toHaveClass('md:flex-1', 'md:max-h-none')

    await screen.findByTestId(`palette-search-hit-document-${CONCEPT}`)
    expect(heights()).toEqual(whileWaiting)
    expect(list.firstElementChild).not.toHaveAttribute('style')

    await user.clear(field())
    expect(dialog).not.toHaveClass(oneHeight)
  })

  it('says when nothing was found, and still offers the search page', async () => {
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
    render(palette())
    await userEvent.type(field(), 'xyz')
    await waitFor(() => expect(screen.getByTestId('palette-search-status')).toHaveTextContent('Kein Inhalt gefunden für „xyz“'))
    expect(screen.getByTestId('palette-workspace-search')).toHaveTextContent('Suche mit Filtern öffnen')
  })

  it('says how many of each kind there are only where the rows show fewer', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    const documents = await screen.findByTestId('palette-group-document')
    expect(documents).toHaveTextContent('3 von 14')
    expect(screen.getByTestId('palette-group-annotation')).not.toHaveTextContent('von')
  })

  it('opens all matches with the project the reader is in still preferred', async () => {
    render(inProject())
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId('palette-group-document')
    await userEvent.click(screen.getByTestId('palette-workspace-search'))
    expect(push).toHaveBeenCalledWith(`/app/search?q=Fluchtweg&near=${PROJECT}`)
  })

  it('offers to ask again when the search failed, and asks again on Enter', async () => {
    let calls = 0
    server.use(
      http.post('*/api/search', () => {
        calls += 1
        return calls === 1 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json(SEARCH_FIXTURE_RESPONSE)
      })
    )
    render(palette())
    typeWithoutPause('xyz')
    const retry = await screen.findByTestId('palette-search-retry')
    await waitFor(() => expect(retry).toHaveAttribute('aria-selected', 'true'))
    await userEvent.keyboard('{Enter}')
    await screen.findByTestId('palette-group-document')
    expect(calls).toBe(2)
  })

  it('says that the search inside documents is not answering, never that nothing is there, shows the names it found and asks again', async () => {
    const section = SEARCH_FIXTURE_RESPONSE.sections.document!
    const two = { ...section, hits: section.hits.slice(0, 2), total: 2, similar: 0, totalIsLowerBound: true }
    let answer: SearchResponse = { ...SEARCH_FIXTURE_RESPONSE, sections: { document: { ...two, hits: [], total: 0 } }, contentPartial: true, contentFailed: true }
    server.use(http.post('*/api/search', () => HttpResponse.json(answer)))
    render(palette())
    typeWithoutPause('xyz')
    const retry = await screen.findByTestId('palette-search-retry')
    expect(screen.getByTestId('palette-search-status')).toHaveTextContent('Die Suche im Inhalt antwortet gerade nicht')
    expect(screen.queryByText(/Kein Inhalt gefunden/)).not.toBeInTheDocument()
    await waitFor(() => expect(retry).toHaveAttribute('aria-selected', 'true'))

    answer = { ...SEARCH_FIXTURE_RESPONSE, sections: { document: two }, contentPartial: true, contentFailed: true }
    await userEvent.keyboard('{Enter}')
    const documents = await screen.findByTestId('palette-group-document')
    expect(documents).not.toHaveTextContent('von')
    expect(screen.getByTestId('palette-search-status')).toHaveTextContent('Gezeigt wird nur, was nach Namen und Angaben passt.')
    expect(screen.getByTestId('palette-search-retry')).toBeInTheDocument()

    answer = { ...SEARCH_FIXTURE_RESPONSE, sections: { document: { ...two, hits: [], total: 0, totalIsLowerBound: false } } }
    await userEvent.click(screen.getByTestId('palette-search-retry'))
    await screen.findByText('Kein Inhalt gefunden für „xyz“')
    expect(screen.queryByTestId('palette-search-retry')).not.toBeInTheDocument()
  })

  it('lists what was opened from here last, newest first, and opens it again', async () => {
    const view = render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await userEvent.click(await screen.findByTestId(`palette-search-hit-document-${CONCEPT}`))
    view.unmount()
    push.mockClear()

    render(palette())
    const recent = screen.getByTestId('palette-recent-opened')
    expect(within(recent).getByText('Zuletzt geöffnet')).toBeInTheDocument()
    const rows = within(recent).getAllByRole('option')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Brandschutzkonzept Wohnhaus Seestadt J7')
    expect(rows[0]).toHaveTextContent('Wohnhaus Seestadt Baufeld J7')
    await userEvent.click(rows[0])
    expect(push).toHaveBeenCalledWith(`/app/projects/${PROJECT}/files?doc=${CONCEPT}`)
  })

  it('lists a document opened anywhere in the app, not only from here', async () => {
    const view = render(palette())
    act(() =>
      useFilePreviewStore.setState({
        file: { id: 'd9', filename: 'EP-07_Schnitt.pdf', displayName: null } as FileItem,
        hidden: false,
        context: { projectId: PROJECT, projectName: 'Hubergasse 14', scope: 'files' },
      })
    )
    view.unmount()
    useFilePreviewStore.setState({ file: null })
    render(palette())
    const row = within(screen.getByTestId('palette-recent-opened')).getByRole('option')
    expect(row).toHaveTextContent('EP-07_Schnitt')
    expect(row).toHaveTextContent('Hubergasse 14')
    await userEvent.click(row)
    expect(push).toHaveBeenCalledWith(`/app/projects/${PROJECT}/files?doc=d9`)
  })

  it('keeps the general entries findable by name, below the hits, and lists no project and no section of one', async () => {
    pathname = `/app/projects/${PROJECT}/files`
    render(palette())
    for (const gone of ['Aktuelles Projekt', 'Projekte', 'Dateien' + ' ', 'Übersicht', 'Einrichtung']) {
      expect(screen.queryByRole('option', { name: gone.trim() })).not.toBeInTheDocument()
    }
    await userEvent.type(field(), 'Profil')
    await screen.findByTestId('palette-workspace-search')
    await userEvent.click(screen.getByRole('option', { name: 'Profil' }))
    expect(push).toHaveBeenCalledWith('/app/profile')
  })

  it('puts the page about the CAD program first, before a file and a chat of that name, and opens with Enter', async () => {
    render(<CadWayIn open>{palette()}</CadWayIn>)
    await userEvent.type(field(), 'Archicad')
    await screen.findByTestId('palette-group-document')
    expect(optionNames()[0]).toMatch(/ in Archicad$/)
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{Enter}')
    expect(push).toHaveBeenCalledWith('/app/cad')
  })

  it('offers the connectors only where they are switched on', async () => {
    const { rerender } = render(palette())
    await userEvent.type(field(), 'Konnektoren')
    expect(screen.queryByRole('option', { name: 'Meine Konnektoren' })).not.toBeInTheDocument()

    rerender(
      <I18nProvider initialLocale="de">
        <CommandPalette open onOpenChange={() => {}} authRequired showConnectors />
      </I18nProvider>,
    )
    await userEvent.click(await screen.findByRole('option', { name: 'Meine Konnektoren' }))
    expect(push).toHaveBeenCalledWith('/app/profile/connectors')
  })

  it('offers where to go next before anything is typed, and signs out only for who types it', async () => {
    render(inProject())
    expect(optionNames()).toEqual(['Chat', 'Automatisierung', 'Postfach', 'Neues Projekt', 'Alle Projekte'])
    await userEvent.type(field(), 'Abmelden')
    await userEvent.click(await screen.findByRole('option', { name: 'Abmelden' }))
    expect(signOut).toHaveBeenCalled()
  })

  it('keeps only options in its listbox, whatever it has to say', async () => {
    const strays = (): Element[] => [...screen.getByRole('listbox').querySelectorAll('[aria-live], [role="separator"], [role="presentation"][aria-busy], button, a')]
    render(inProject())
    expect(strays()).toEqual([])
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId('palette-group-document')
    expect(strays()).toEqual([])
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
    await userEvent.type(field(), 'zz')
    await waitFor(() => expect(screen.getByTestId('palette-search-status')).toHaveTextContent('Kein Inhalt gefunden'))
    expect(strays()).toEqual([])
  })

  it('says when only a replaced revision matches, and opens the search page showing it', async () => {
    const document = { hits: [], total: 0, totalIsLowerBound: false, nextCursor: null, olderHidden: true }
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: { document } })))
    render(palette())
    await userEvent.type(field(), 'EP-03 A')
    expect(await screen.findByText('Nur eine ältere, bereits ersetzte Fassung passt.')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('palette-workspace-search'))
    expect(push).toHaveBeenCalledWith('/app/search?q=EP-03+A&current=0')
  })

  const chosen = (): string | null => screen.getByRole('option', { selected: true }).textContent

  it.each([
    ['Büro', /^Brandschutzkonzept/],
    ['Projekte', /^Alle Projekte/],
    ['profil', /^Profil/],
  ])('Enter on „%s“ opens what it most likely means: a page only when its name holds the typed words whole', async (typed, opens) => {
    render(
      <I18nProvider initialLocale="de">
        <CommandPalette open onOpenChange={() => {}} authRequired destinations={jumpTargets({ canAccessOfficeShelf: true })} projectId={PROJECT} />
      </I18nProvider>
    )
    await userEvent.type(field(), typed)
    await screen.findByTestId('palette-group-document')
    await waitFor(() => expect(chosen()).toMatch(opens))
    const names = screen.getAllByRole('option').map((option) => option.textContent ?? '')
    expect(names[0]).toMatch(opens)
    if (typed === 'Büro') expect(names.some((name) => name.startsWith('Bürobibliothek'))).toBe(true)
  })

  it('always has a row chosen: a hit the next words no longer find hands over to a question in the chat', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId('palette-group-document')
    await waitFor(() => expect(chosen()).toMatch(/^Brandschutzkonzept/))
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
    await userEvent.type(field(), 'zz')
    await waitFor(() => expect(chosen()).toBe(`${PRODUCT_NAME} fragen: „Fluchtwegzz“`))
  })

  it.each([
    ['the project’s chat', true, PROJECT],
    ['the personal chat', false, null],
  ])('carries words nothing was found for into %s on Enter, also held', async (_, insideProject, projectId) => {
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
    render(insideProject ? inProject() : palette())
    typeWithoutPause('Dachneigung prüfen')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(push).toHaveBeenCalledWith(askHref(projectId, 'Dachneigung prüfen')))
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('offers the question below the hits, and never in place of one', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId('palette-group-document')
    await waitFor(() => expect(chosen()).toMatch(/^Brandschutzkonzept/))
    const names = screen.getAllByRole('option').map((option) => option.textContent ?? '')
    expect(names.findIndex((name) => name.startsWith(`${PRODUCT_NAME} fragen`))).toBeGreaterThan(names.findIndex((name) => name.startsWith('Brandschutzkonzept')))
  })

  it('does not put a question first where only one kind was searched', async () => {
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
    render(palette())
    await userEvent.click(screen.getByTestId('palette-kind-chats'))
    await userEvent.type(field(), 'Dachneigung')
    await waitFor(() => expect(screen.getByTestId('palette-search-status')).toHaveTextContent(/gefunden/))
    expect(chosen()).not.toContain(`${PRODUCT_NAME} fragen`)
  })

  it.each(['Abm', 'Design', 'umschalten'])('never signs out or switches the theme for a part of the name: „%s“ and Enter, also held', async (typed) => {
    signOut.mockClear()
    const theme = useLayoutStore.getState().theme
    let answer: (() => void) | null = null
    server.use(
      http.post('*/api/search', async () => {
        await new Promise<void>((resolve) => {
          answer = resolve
        })
        return HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })
      })
    )
    render(palette())
    typeWithoutPause(typed)
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(answer).not.toBeNull())
    expect(await screen.findByRole('option', { name: typed === 'Abm' ? 'Abmelden' : 'Design umschalten' })).toBeInTheDocument()
    answer!()
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/app/search?q=${typed}`))
    expect(chosen()).toMatch(/^Suche mit Filtern öffnen/)
    await userEvent.keyboard('{Enter}')
    expect(push).toHaveBeenCalledTimes(2)
    expect(signOut).not.toHaveBeenCalled()
    expect(useLayoutStore.getState().theme).toBe(theme)
  })

  it('says that the office’s server was not searched, and leads to where it is', async () => {
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {}, stillReading: 0, projectsOnServer: 2 })))
    render(palette())
    typeWithoutPause('Bewehrungsplan')
    expect(await screen.findByText('Auf dem Büroserver wurde hier noch nicht gesucht.')).toBeInTheDocument()
    expect(screen.getByTestId('palette-workspace-search')).toHaveTextContent('Auf dem Büroserver suchen')
  })

  it('offers the spelling that finds something, and Enter searches for it, also when it was pressed early', async () => {
    const suggest = http.post('*/api/search', async ({ request }) => {
      const { text } = (await request.json()) as SearchBody
      return HttpResponse.json(text === 'Fluchtwge' ? { ...SEARCH_FIXTURE_RESPONSE, sections: {}, suggestion: 'Fluchtweg', stillReading: 2 } : SEARCH_FIXTURE_RESPONSE)
    })
    server.use(suggest)
    const view = render(palette())
    typeWithoutPause('Fluchtwge')
    await waitFor(() => expect(chosen()).toMatch(/^Meinten Sie „Fluchtweg“\?/))
    expect(screen.getByText('2 Dateien werden noch gelesen. Ihr Inhalt ist auffindbar, sobald sie fertig sind.')).toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    expect(field()).toHaveValue('Fluchtweg')
    await screen.findByTestId('palette-group-document')
    expect(push).not.toHaveBeenCalled()
    view.unmount()

    render(palette())
    typeWithoutPause('Fluchtwge')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(field()).toHaveValue('Fluchtweg'))
    expect(push).not.toHaveBeenCalled()
  })

  it('chooses the page that begins so when nothing else was found', async () => {
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
    render(inProject())
    await userEvent.type(field(), 'Autom')
    await waitFor(() => expect(chosen()).toMatch(/^Automatisierung/))
    await userEvent.keyboard('{Enter}')
    expect(push).toHaveBeenCalledWith(`/app/projects/${PROJECT}/automation`)
  })

  it('goes to a page of the app by its name, once a word of it is typed', async () => {
    render(
      <I18nProvider initialLocale="de">
        <CommandPalette open onOpenChange={() => {}} authRequired destinations={jumpTargets({ showAutomation: true, canAccessInbox: true })} projectId={PROJECT} />
      </I18nProvider>
    )
    await userEvent.type(field(), 'Autom')
    await userEvent.click(within(await screen.findByTestId('palette-places')).getByRole('option', { name: /Automatisierung/ }))
    expect(push).toHaveBeenCalledWith(`/app/projects/${PROJECT}/automation`)
  })

  it('after a change of kind shows no hit of the kind before, and Enter waits for the new answer', async () => {
    let release: (() => void) | null = null
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId(`palette-search-hit-document-${CONCEPT}`)
    server.use(
      http.post('*/api/search', async ({ request }) => {
        const body = (await request.json()) as SearchBody
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return HttpResponse.json(ofKinds(body.kinds))
      })
    )
    await userEvent.click(screen.getByTestId('palette-kind-chats'))
    expect(field()).toHaveFocus()
    expect(screen.queryByTestId(`palette-search-hit-document-${CONCEPT}`)).not.toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    expect(push).not.toHaveBeenCalled()
    await waitFor(() => expect(release).not.toBeNull())
    release!()
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/\/chat\?session=/)))
  })

  it('Enter on a kind chooses the kind and opens nothing', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await screen.findByTestId(`palette-search-hit-document-${CONCEPT}`)
    screen.getByTestId('palette-kind-chats').focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(asked.at(-1)?.body.kinds).toEqual(['conversation']))
    expect(push).not.toHaveBeenCalled()
  })

  it('carries the chosen kind to the search page, with the count of that kind', async () => {
    render(palette())
    await userEvent.type(field(), 'Fluchtweg')
    await userEvent.click(screen.getByTestId('palette-kind-chats'))
    const all = await screen.findByTestId('palette-workspace-search')
    await waitFor(() => expect(all).toHaveTextContent('Den einen Treffer mit Filtern öffnen'))
    await userEvent.click(all)
    expect(push).toHaveBeenCalledWith('/app/search?q=Fluchtweg&kind=conversation')
  })
})

describe('CommandPalette: a new page', () => {
  const onOpenChange = vi.fn()
  const offer = (over: Partial<NewPage> = {}): NewPage => ({ creating: false, create: vi.fn(async () => true), ...over })

  function Files({ page }: { page: NewPage | null }): null {
    useOfferNewPageInFiles(page)
    return null
  }
  function Project({ page }: { page: NewPage | null }): null {
    useOfferNewPageInProject(page)
    return null
  }
  function Own({ page }: { page: NewPage | null }): null {
    useOfferNewPageInOwnFiles(page)
    return null
  }
  const withPalette = (around: ReactElement | null): ReactElement => (
    <I18nProvider initialLocale="de">
      {around}
      <CommandPalette open onOpenChange={onOpenChange} authRequired />
    </I18nProvider>
  )

  beforeEach(() => {
    onOpenChange.mockClear()
    pathname = '/app/projects'
    server.use(http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {} })))
  })

  it('is made where the person is, and closes the palette once it is there', async () => {
    const page = offer()
    render(withPalette(<Files page={page} />))
    const entry = screen.getByTestId('palette-new-page')
    expect(entry).toHaveTextContent('Neue Seite')
    expect(entry).toHaveAttribute('data-attr', 'palette-new-page')
    await userEvent.click(entry)
    expect(page.create).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('stays open when none came of it, and shows that one is being made', async () => {
    const refused = offer({ create: vi.fn(async () => false) })
    const { rerender } = render(withPalette(<Files page={refused} />))
    await userEvent.click(screen.getByTestId('palette-new-page'))
    expect(refused.create).toHaveBeenCalledTimes(1)
    expect(onOpenChange).not.toHaveBeenCalled()

    rerender(withPalette(<Files page={offer({ creating: true })} />))
    expect(screen.getByTestId('palette-new-page')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('palette-new-page')).toHaveTextContent('Seite wird angelegt')
  })

  it('goes to the open folder rather than to the project around it, and nowhere where the folder may only be read', async () => {
    const inFolder = offer()
    const inProject = offer()
    const { rerender } = render(withPalette(<><Project page={inProject} /><Files page={inFolder} /></>))
    await userEvent.click(screen.getByTestId('palette-new-page'))
    expect(inFolder.create).toHaveBeenCalledTimes(1)
    expect(inProject.create).not.toHaveBeenCalled()

    rerender(withPalette(<><Project page={inProject} /><Files page={null} /></>))
    expect(screen.queryByTestId('palette-new-page')).not.toBeInTheDocument()

    rerender(withPalette(<Project page={inProject} />))
    await userEvent.click(screen.getByTestId('palette-new-page'))
    expect(inProject.create).toHaveBeenCalledTimes(1)
  })

  it('goes into the own files where no project is around, and into the project where one is', async () => {
    const own = offer()
    const inProject = offer()
    const { rerender } = render(withPalette(<Own page={own} />))
    await userEvent.click(screen.getByTestId('palette-new-page'))
    expect(own.create).toHaveBeenCalledTimes(1)

    rerender(withPalette(<><Own page={own} /><Project page={inProject} /></>))
    await userEvent.click(screen.getByTestId('palette-new-page'))
    expect(inProject.create).toHaveBeenCalledTimes(1)
    expect(own.create).toHaveBeenCalledTimes(1)
  })

  it('takes the words that were typed as its title', async () => {
    const page = offer()
    render(withPalette(<Files page={page} />))
    expect(screen.queryByTestId('palette-new-page-named')).not.toBeInTheDocument()
    await userEvent.type(field(), 'Attika Haus B')
    await userEvent.click(await screen.findByTestId('palette-new-page-named'))
    expect(page.create).toHaveBeenCalledWith({ title: 'Attika Haus B' })
  })

  it('is not offered outside of a place that takes one', () => {
    render(withPalette(null))
    expect(screen.queryByTestId('palette-new-page')).not.toBeInTheDocument()
  })

  it('is never what Enter does for a search that found nothing', async () => {
    const page = offer()
    render(withPalette(<Files page={page} />))
    await userEvent.type(field(), 'Seite')
    expect(await screen.findByTestId('palette-new-page')).toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect(page.create).not.toHaveBeenCalled()
  })
})

describe('CommandPalette inside the CAD program', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('starts no page and no project, and still finds another project', () => {
    vi.stubGlobal('CadHost', {})
    pathname = '/app/projects'
    render(palette())
    expect(optionNames()).toContain('Alle Projekte')
    expect(optionNames()).not.toContain('Neues Projekt')
    expect(optionNames()).not.toContain('Neue Seite')
  })
})
