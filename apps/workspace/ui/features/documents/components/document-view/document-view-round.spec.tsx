import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams('doc=doc-1'),
}))

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const ROUND = {
  id: 'rev-1',
  documentId: 'doc-1',
  revisionNumber: 1,
  dueOn: null,
  note: null,
  startedBy: 'user_anna',
  startedAt: '2026-12-01T08:00:00.000Z',
  closedAt: null,
  people: [],
}

function serve({ canInvite = false, canMeet = false, round = false }: { canInvite?: boolean; canMeet?: boolean; round?: boolean }) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true, canInvite, canMeet })
    if (url.endsWith('/review/meeting')) return json({ meeting: null, records: [], minutes: [], proposal: null })
    if (url.endsWith('/review/meeting/proposal')) {
      return json({ proposal: { sheets: [{ documentId: 'doc-1', name: 'Grundriss EG' }], people: [] } })
    }
    if (url.endsWith('/review/visit')) return json({ previousVisitAt: null })
    if (url.endsWith('/review')) return json({ review: round ? ROUND : null, previousVisitAt: null })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
}

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await screen.findByTestId('inline-annotate')
  await user.click(within(screen.getByTestId('document-view-header')).getByTestId('document-actions-trigger'))
}

describe('the review round in the one view', () => {
  it('offers „Einladen" in ⋯ to a reader the office lets invite, and starts the round there', async () => {
    serve({ canInvite: true })
    const user = userEvent.setup()
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)

    await openMenu(user)
    await user.click(await screen.findByTestId('document-view-invite'))

    expect(await screen.findByRole('dialog', { name: 'Start review' })).toBeInTheDocument()
  })

  it('offers no „Einladen" where invites are off', async () => {
    serve({ canInvite: false })
    const user = userEvent.setup()
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)

    await openMenu(user)

    expect(await screen.findByRole('menuitem', { name: 'Download' })).toBeInTheDocument()
    expect(screen.queryByTestId('document-view-invite')).toBeNull()
  })

  it('offers „Jour fixe starten" and „Protokoll erstellen" in ⋯ while a round runs, and starts the meeting there', async () => {
    serve({ canMeet: true, round: true })
    const user = userEvent.setup()
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)

    await openMenu(user)
    expect(await screen.findByTestId('document-view-minutes')).toBeInTheDocument()
    await user.click(screen.getByTestId('document-view-meeting'))

    expect(await screen.findByRole('dialog', { name: 'Start meeting' })).toBeInTheDocument()
  })

  it('offers no meeting outside a running round', async () => {
    serve({ canMeet: true })
    const user = userEvent.setup()
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)

    await openMenu(user)

    expect(await screen.findByRole('menuitem', { name: 'Download' })).toBeInTheDocument()
    expect(screen.queryByTestId('document-view-meeting')).toBeNull()
    expect(screen.queryByTestId('document-view-minutes')).toBeNull()
  })
})
