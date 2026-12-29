import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import type { ServerOrigin, ServerStanding } from '@/lib/file-server/wire'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'

const api = vi.hoisted(() => ({ askServerOrigin: vi.fn(), fileIntoProject: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/features/knowledge/components/pdf-document-view', () => ({ PdfDocumentView: () => <div data-testid="inline-viewer" /> }))

const origin: ServerOrigin = {
  serverName: 'SRV-BUERO',
  path: 'Projekte/2024_017 Lindengasse/Pläne/plan.pdf',
  at: '/server/2024_017 Lindengasse/Pläne/plan.pdf',
  modified: '2026-12-02T08:00:00.000Z',
  keptAt: '2026-12-28T12:00:00.000Z',
  keptBy: 'u1',
  versionId: null,
}

async function detailsWhere(state: ServerStanding['state']): Promise<{ onServer: HTMLElement; indexed: HTMLElement }> {
  api.askServerOrigin.mockResolvedValue({ origin, standing: { state, modified: '2026-12-20T08:00:00.000Z', likely: null } })
  render(<DocumentView placement="page" file={{ ...mockFile, summary: 'Ground floor' }} projectId="proj-1" canManage />)
  openDetails()
  await waitFor(() => expect(screen.getByTestId('server-origin-state')).toHaveAttribute('data-state', state))
  return { onServer: screen.getByTestId('server-origin'), indexed: screen.getByText('Ground floor') }
}

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/status')) return Response.json({ id: 'doc-1', serverOrigin: origin, serverLinked: true })
    if (url.endsWith('/annotations')) return Response.json({ annotations: [], canAnnotate: true })
    if (url.endsWith('/preview')) return Response.json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return Response.json({}, { status: 404 })
  })
})
afterEach(() => vi.restoreAllMocks())

describe('the office’s server in the details of a document', () => {
  it('comes first when it has a newer state', async () => {
    const { onServer, indexed } = await detailsWhere('newer')
    expect(onServer.compareDocumentPosition(indexed)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(screen.getAllByTestId('server-origin')).toHaveLength(1)
  })

  it('stands below what the document says when there is nothing to do', async () => {
    const { onServer, indexed } = await detailsWhere('same')
    expect(onServer.compareDocumentPosition(indexed)).toBe(Node.DOCUMENT_POSITION_PRECEDING)
  })
})
