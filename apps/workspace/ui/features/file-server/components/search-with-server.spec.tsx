import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { SEARCH_FIXTURE_RESPONSE } from '@/app/dev/_fixtures/search'
import type { OfficeServerAnswer, OfficeServerHit } from '@/lib/file-server/wire'
import type { SearchResponse } from '@/lib/search/search-wire'
import { server } from '@/mocks/server'
import { serverHref } from '@/shared/navigation/server-href'
import { render, screen, waitFor } from '@/test-utils'
import { SearchWithServer } from './search-with-server'

const url = vi.hoisted(() => ({ search: '' }))
const go = vi.hoisted(() => (href: string) => void (url.search = href.split('?')[1] ?? ''))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: go, replace: go, refresh: vi.fn() }), usePathname: () => '/app/search', useSearchParams: () => new URLSearchParams(url.search) }))

const hit = (name: string, over: Partial<OfficeServerHit> = {}): OfficeServerHit => ({ projectId: 'lindengasse', projectName: 'Lindengasse 12', path: `/server/2024_017 Lindengasse/02 Pläne/${name}`, size: 10, modified: '2026-12-11T15:40:00.000Z', ...over })
const NOTHING: OfficeServerAnswer = { projects: 2, hits: [], total: 0, unsearched: [] }

const asked: unknown[] = []
function answering(onServer: OfficeServerAnswer | null, inWorkspace: Partial<SearchResponse> = {}): void {
  server.use(
    http.post('*/api/search', () => HttpResponse.json({ ...SEARCH_FIXTURE_RESPONSE, sections: {}, understood: undefined, building: [], stillReading: 0, projectsOnServer: 2, ...inWorkspace })),
    http.get('*/api/search/saved', () => HttpResponse.json({ items: [] })),
    http.post('*/api/search/office-server', async ({ request }) => {
      asked.push(await request.json())
      return onServer ? HttpResponse.json(onServer) : HttpResponse.json({ error: 'down' }, { status: 500 })
    })
  )
}
const show = (search: string) => {
  url.search = search
  return render(<SearchWithServer surface={{ kind: 'office' }} />)
}

describe('the office’s search', () => {
  beforeEach(() => void (asked.length = 0))

  it('shows what the office’s server has under these words, each with its project and the way there', async () => {
    const hits = Array.from({ length: 7 }, (_, at) => hit(`S-10${at}.pdf`))
    answering({ ...NOTHING, hits, total: 7 })
    show('q=S-10')
    const rows = await screen.findAllByTestId('found-in-office-hit')
    expect(asked).toEqual([{ text: 'S-10' }])
    expect(rows).toHaveLength(5)
    expect(rows[0]).toHaveTextContent('Lindengasse 12')
    expect(rows[0]).toHaveTextContent('02 Pläne')
    expect(rows[0]).toHaveAttribute('href', serverHref('lindengasse', hits[0].path))
    await userEvent.click(screen.getByTestId('found-in-office-all'))
    expect(screen.getAllByTestId('found-in-office-hit')).toHaveLength(7)
  })

  it('says that only names were searched, and which projects could not be', async () => {
    answering({ ...NOTHING, unsearched: [{ projectId: 'j7', projectName: 'Seestadt J7', because: 'away' }] })
    show('q=Bewehrung')
    expect(await screen.findByTestId('found-in-office-away')).toHaveTextContent('Not reachable and therefore not searched: Seestadt J7.')
    expect(screen.getByTestId('found-in-office')).toHaveTextContent('Only file names are searched here.')
  })

  it('never says that nothing is there when no project could be asked', async () => {
    answering({ ...NOTHING, unsearched: ['A', 'B'].map((projectName) => ({ projectId: projectName, projectName, because: 'late' as const })) })
    show('q=Bewehrung')
    expect(await screen.findByTestId('found-in-office-late')).toHaveTextContent('A, B')
    expect(screen.getByTestId('found-in-office')).not.toHaveTextContent('No file is called')
  })

  it('can be asked again when it failed', async () => {
    answering(null)
    show('q=Bewehrung')
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(asked).toHaveLength(2))
  })

  it('says that filters leave the server out, and asks nothing', async () => {
    answering(NOTHING)
    show('q=Bewehrung&view=register')
    expect(await screen.findByTestId('search-note-on-server')).toHaveTextContent('The office server was not searched')
    expect(asked).toEqual([])
    await userEvent.click(screen.getByTestId('search-on-server'))
    expect(url.search).not.toContain('register')
  })

  it('says nothing of a server to somebody whose projects have none', async () => {
    answering(NOTHING, { projectsOnServer: undefined })
    show('q=Bewehrung')
    await screen.findByTestId('search-empty')
    expect(screen.queryByTestId('found-in-office')).toBeNull()
    expect(asked).toEqual([])
  })
})
