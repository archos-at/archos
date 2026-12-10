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

function serve({ canInvite }: { canInvite: boolean }) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true, canInvite })
    if (url.endsWith('/review/visit')) return json({ previousVisitAt: null })
    if (url.endsWith('/review')) return json({ review: null, previousVisitAt: null })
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
})
