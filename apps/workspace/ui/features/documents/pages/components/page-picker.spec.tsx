import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { server } from '@/mocks/server'
import { render, screen, waitFor } from '@/test-utils'
import { pageHit, pageId, rememberPages, searchRoute } from '../page-choices.fixtures'
import { PagePicker } from './page-picker'

vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: { id: 'reader-1' }, organizationId: 'org-1' }) }))

const rows = (): string[] => screen.queryAllByTestId('page-picker-page').map((row) => row.textContent ?? '')
const field = () => screen.getByTestId('page-picker-search')

function open(holding: string[] = []) {
  const onPick = vi.fn()
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <PagePicker label="Zu Seite hinzufügen" nearProjectId="proj-1" holding={new Set(holding)} onPick={onPick} />
    </I18nProvider>
  )
  return { onPick, user: userEvent.setup() }
}

beforeEach(() => window.localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('picking a page', () => {
  it('starts with the pages last opened, then the newest others, and takes the first on Enter', async () => {
    rememberPages([1, 'Protokoll'], [2, 'Bauphysik'])
    const { asked, handler } = searchRoute(({ scope }) =>
      scope === 'office' ? [pageHit(3, 'Älter'), pageHit(1, 'Protokoll'), pageHit(5, 'Neuer')] : [pageHit(4, 'Notizen', { shelf: 'personal', projectId: null, projectName: null })]
    )
    server.use(handler)
    const { onPick, user } = open()
    expect(rows()).toEqual(['ProtokollHaus am Hang', 'BauphysikHaus am Hang'])
    expect(field()).toHaveFocus()
    await waitFor(() => expect(rows()).toEqual(['ProtokollHaus am Hang', 'BauphysikHaus am Hang', 'NeuerHaus am Hang', 'NotizenMeine Ablage', 'ÄlterHaus am Hang']))
    expect(asked.map(({ scope }) => scope)).toEqual(['office', 'personal'])
    expect(asked[0]?.body).toMatchObject({ kinds: ['document'], filters: { fileTypes: ['md', 'markdown'] }, nearProjectId: 'proj-1' })
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: pageId(1), title: 'Protokoll', href: `/app/projects/proj-1/files?doc=${pageId(1)}` }))
  })

  it('shows the icon of a page, of one opened before as well', async () => {
    rememberPages([1, 'Protokoll'])
    const { handler } = searchRoute(({ scope }) => (scope === 'office' ? [pageHit(1, 'Protokoll', { pageIcon: '📋' }), pageHit(3, 'Bauphysik', { pageIcon: '🧱' }), pageHit(2, 'Ohne')] : []))
    server.use(handler)
    open()
    await waitFor(() => expect(rows()).toEqual(['📋ProtokollHaus am Hang', '🧱BauphysikHaus am Hang', 'OhneHaus am Hang']))
  })

  it('leaves out a Markdown file the server knows for no page', async () => {
    const { handler } = searchRoute(({ scope }) => (scope === 'office' ? [pageHit(9, 'Bericht', { isPage: false }), pageHit(2, 'Bauphysik', { isPage: true })] : []))
    server.use(handler)
    open()
    await waitFor(() => expect(rows()).toEqual(['BauphysikHaus am Hang']))
  })

  it('searches by title as one types, titles before pages that only mention the words', async () => {
    rememberPages([1, 'Protokoll'], [2, 'Bauphysik'])
    const { handler } = searchRoute(({ scope, body }) =>
      scope === 'office' && body.text === 'phys' ? [pageHit(6, 'Mappe', { matchedOn: ['content'] }), pageHit(7, 'Physik im Bestand')] : []
    )
    server.use(handler)
    const { onPick, user } = open()
    await user.type(field(), 'phys')
    expect(rows()).toEqual(['BauphysikHaus am Hang'])
    await waitFor(() => expect(rows()).toEqual(['BauphysikHaus am Hang', 'Physik im BestandHaus am Hang', 'MappeHaus am Hang']))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: pageId(7), title: 'Physik im Bestand' }))
  })

  it('never picks a page found for other words than the ones typed', async () => {
    let answer = (): void => undefined
    const later = new Promise<void>((resolve) => (answer = resolve))
    const { asked, handler } = searchRoute(async ({ scope, body }) => {
      if (body.text === 'Dach') await later
      return scope === 'office' ? [body.text === 'Dach' ? pageHit(8, 'Dachausbau') : pageHit(9, 'Irgendwas')] : []
    })
    server.use(handler)
    const { onPick, user } = open()
    await screen.findByText('Irgendwas')
    await user.type(field(), 'Dach{Enter}')
    expect(rows()).toEqual([])
    expect(onPick).not.toHaveBeenCalled()
    await waitFor(() => expect(asked.some(({ body }) => body.text === 'Dach')).toBe(true))
    answer()
    await screen.findByText('Dachausbau')
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: pageId(8) }))
  })

  it('marks a page that already holds the answer', async () => {
    rememberPages([1, 'Protokoll'], [2, 'Bauphysik'])
    server.use(searchRoute(() => []).handler)
    open([pageId(2)])
    expect(screen.getAllByRole('img', { name: 'Schon hinzugefügt' })).toHaveLength(1)
    expect(screen.getAllByTestId('page-picker-page')[1]).toContainElement(screen.getByRole('img', { name: 'Schon hinzugefügt' }))
  })

  it('says so when there is no page, when none is found and when the search does not answer', async () => {
    server.use(searchRoute(() => []).handler)
    const { user } = open()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Es gibt noch keine Seiten.'))
    await user.type(field(), 'x')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Keine Seite gefunden.'))
    server.use(http.post('/api/search', () => HttpResponse.json({}, { status: 503 })))
    await user.type(field(), 'y')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Die Suche antwortet gerade nicht.'))
  })

  it('leaves the keyboard of a touch screen down', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query !== '(pointer: fine)', addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    rememberPages([1, 'Protokoll'])
    server.use(searchRoute(() => []).handler)
    open()
    expect(field()).not.toHaveFocus()
    expect(document.activeElement).toContainElement(field())
  })

  it('offers one shelf alone when it is given one: neither pages last opened elsewhere nor the page left out', async () => {
    rememberPages([1, 'Protokoll'])
    const { asked, handler } = searchRoute(() => [pageHit(2, 'Notizen', { shelf: 'personal', projectId: null, projectName: null }), pageHit(3, 'Diese', { shelf: 'personal', projectId: null, projectName: null })])
    server.use(handler)
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <PagePicker label="In eine Seite verschieben" shelf={{ scope: 'personal' }} except={new Set([pageId(3)])} onPick={vi.fn()} />
      </I18nProvider>
    )
    await waitFor(() => expect(rows()).toEqual(['Notizen']))
    expect(asked.map(({ scope }) => scope)).toEqual(['personal'])
  })
})
