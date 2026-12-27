import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@/test-utils'
import type { AnnotationView } from '@/lib/annotations/types'
import type { SheetRevision, SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import { sheetRevision } from '@/lib/documents/sheet-revisions-wire.fixtures'
import { OlderRevisionPanel } from './older-revision-panel'
import { OlderTitleBlockWarning } from './older-title-block-warning'
import { RevisionsMenu } from './revisions-menu'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T10:00:00Z'))
})
afterAll(() => {
  vi.useRealTimers()
})

const revision = (number: number, overrides: Partial<SheetRevision> = {}): SheetRevision =>
  sheetRevision(number, { uploadedAt: '2026-10-16T09:00:00.000Z', ...overrides })

const REVISIONS = [
  revision(4, {
    current: true,
    titleBlock: { code: 'D', issuedOn: '2026-12-15' },
    review: { id: 'r4', dueOn: '2026-12-22', closedAt: null },
    brought: { changes: 8, correctionsDone: 4 },
  }),
  revision(3, { titleBlock: { code: 'C', issuedOn: '2026-11-27' }, review: { id: 'r3', dueOn: '2026-12-11', closedAt: '2026-12-11T16:00:00Z' } }),
  revision(2, { titleBlock: { code: 'B', issuedOn: '2026-11-06' }, note: 'Unit layouts after the client meeting', review: { id: 'r2', dueOn: null, closedAt: '2026-11-20T16:00:00Z' } }),
  revision(1, { titleBlock: { code: 'A', issuedOn: '2026-10-16' } }),
]

describe('RevisionsMenu (v14)', () => {
  it('opens from "Revision 4" and says, per row, issued, title block, uploader, review and what it brought', async () => {
    const user = userEvent.setup()
    render(<RevisionsMenu revisions={REVISIONS} shownNumber={4} onOpen={() => {}} onUpload={() => {}} />)
    const chip = screen.getByRole('button', { name: 'Revision 4' })
    expect(chip).toHaveAttribute('data-attr', 'review-revisions-open')
    await user.click(chip)
    const menu = await screen.findByTestId('review-revisions')
    expect(within(menu).getByText('Revisions')).toBeInTheDocument()
    const rows = within(menu).getAllByTestId('review-revision-row')
    expect(rows.map((row) => row.textContent)).toEqual([
      'Revision 4· issued 15 Dec · title block: Duploaded 16 Oct, 9:00 AM by Anna Berger · review until 22 Dec8 changes · 4 corrections done',
      'Revision 3· issued 27 Nov · title block: Cuploaded 16 Oct, 9:00 AM by Anna Berger · review closed 11 Dec',
      'Revision 2· issued 6 Nov · title block: Buploaded 16 Oct, 9:00 AM by Anna Berger · review closed 20 NovUnit layouts after the client meeting',
      'Revision 1· issued 16 Oct · title block: Auploaded 16 Oct, 9:00 AM by Anna Berger · no reviewFirst issue',
    ])
    expect(within(rows[0]).getByTestId('review-revision-open')).toHaveAttribute('aria-current', 'true')
    expect(within(menu).getByTestId('review-revision-upload')).toHaveTextContent('Upload new revision')
  })

  it('tells the revisions of one day apart by their time', async () => {
    const unprinted = { titleBlock: { code: null, issuedOn: null } }
    const sameDay = [revision(2, { ...unprinted, current: true, uploadedAt: '2026-12-15T14:20:00.000Z' }), revision(1, { ...unprinted, uploadedAt: '2026-12-15T08:05:00.000Z' })]
    render(<RevisionsMenu revisions={sameDay} shownNumber={2} onOpen={() => {}} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Revision 2' }))
    const [later, earlier] = await screen.findAllByTestId('review-revision-row')
    expect(later).toHaveTextContent('uploaded 15 Dec, 2:20 PM')
    expect(earlier).toHaveTextContent('uploaded 15 Dec, 8:05 AM')
  })

  it('opens the row’s revision, and offers the changes since it only where there is a lens to open', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    const onCompare = vi.fn()
    render(<RevisionsMenu revisions={REVISIONS} shownNumber={4} onOpen={onOpen} onCompare={onCompare} comparesWith={3} />)
    await user.click(screen.getByRole('button', { name: 'Revision 4' }))
    const rows = await screen.findAllByTestId('review-revision-row')
    expect(within(rows[0]).queryByTestId('review-revision-compare')).toBeNull()
    expect(screen.queryByTestId('review-revision-upload')).toBeNull()
    await user.click(within(rows[2]).getByTestId('review-revision-open'))
    expect(onOpen).toHaveBeenCalledWith('v2')
    await user.click(screen.getByRole('button', { name: 'Revision 4' }))
    await user.click(within(await screen.findByTestId('review-revisions')).getAllByTestId('review-revision-compare')[0])
    expect(onCompare).toHaveBeenCalledWith(expect.objectContaining({ number: 3 }))
  })
})

describe('OlderRevisionPanel (v7)', () => {
  const view: SheetRevisionView = {
    documentId: 'doc_1',
    revision: REVISIONS[2],
    currentNumber: 4,
    replacedAt: '2026-11-27T10:00:00Z',
    asOf: '2026-12-15T10:00:00Z',
    review: {
      id: 'r2',
      documentId: 'doc_1',
      revisionNumber: 2,
      dueOn: null,
      note: null,
      startedBy: 'user_me',
      startedAt: '2026-11-10T10:00:00Z',
      closedAt: '2026-11-20T16:00:00Z',
      people: [
        { personId: 'user_anna', name: 'Anna Berger', role: 'drafts', label: null, external: false, response: null, responseNote: null, respondedAt: null },
        { personId: 'guest_j', name: 'Jakob Huber', role: 'responds', label: 'Structural', external: true, response: 'comments_proceed', responseNote: null, respondedAt: '2026-11-18T10:00:00Z' },
        { personId: 'user_andreas', name: 'Andreas Wolf', role: 'follows', label: null, external: false, response: null, responseNote: null, respondedAt: null },
      ],
    },
    items: Array.from({ length: 8 }, (_, index) => ({ annotationId: `a${index + 1}`, number: index + 1, state: 'closed' as const, closedHow: 'resolved' as const, closedInRevision: 3 })),
  }
  const items = view.items.map(
    (item) =>
      ({ id: item.annotationId, number: item.number, title: `Item ${item.number}`, body: '', status: 'resolved', authorKind: 'person', createdBy: 'user_me', canEdit: false, canDelete: false, replies: [] }) as unknown as AnnotationView
  )

  it('dates the close and a response by the day here, as the revisions menu does', () => {
    vi.stubEnv('TZ', 'Europe/Vienna')
    const people = view.review!.people.map((person) => (person.response ? { ...person, respondedAt: '2026-11-18T23:30:00Z' } : person))
    render(<OlderRevisionPanel view={{ ...view, review: { ...view.review!, closedAt: '2026-11-20T23:30:00Z', people } }} items={items} onOpen={vi.fn()} />)
    expect(screen.getByTestId('review-older-panel')).toHaveTextContent('closed 21 Nov')
    expect(screen.getByTestId('review-older-panel')).toHaveTextContent('comments, proceed · 19 Nov')
    vi.unstubAllEnvs()
  })

  it('shows the review of that time read-only: its closed items, who was in it, and its minutes', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<OlderRevisionPanel view={view} items={items} onOpen={onOpen} minutes={{ day: '2026-11-20', open: () => {} }} />)
    const panel = screen.getByTestId('review-older-panel')
    expect(panel).toHaveTextContent('Review · Revision 2')
    expect(panel).toHaveTextContent('closed 20 Nov')
    expect(within(panel).getByRole('heading', { name: 'Closed · 8' })).toBeInTheDocument()
    const rows = within(panel).getAllByTestId('review-older-row')
    expect(rows.map((row) => row.textContent)).toEqual(['Item 1No. 1 · closed in Revision 3', 'Item 2No. 2 · closed in Revision 3', 'Item 3No. 3 · closed in Revision 3'])
    expect(within(panel).getByTestId('review-older-more')).toHaveTextContent('5 more')
    expect(within(panel).getAllByTestId('review-older-person').map((row) => row.textContent)).toEqual([
      'ABAnna Bergerdrafts',
      'JHJakob HuberStructural · comments, proceed · 18 Nov',
      'AWAndreas Wolffollowed',
    ])
    expect(within(panel).getByRole('button', { name: 'Open minutes of 20 Nov' })).toBeInTheDocument()
    expect(within(panel).queryByRole('textbox')).toBeNull()
    await user.click(rows[0])
    expect(onOpen).toHaveBeenCalledWith(items[0])
  })
})

describe('OlderTitleBlockWarning (v13)', () => {
  it('says what the file’s title block reads against the current revision, and waits for a yes', async () => {
    const user = userEvent.setup()
    const onUploadAnyway = vi.fn()
    const onCancel = vi.fn()
    render(
      <OlderTitleBlockWarning
        older={{ reason: 'older_title_block', file: { code: 'B', issuedOn: '2026-11-06' }, current: { code: 'C', issuedOn: '2026-11-27', number: 3 } }}
        onUploadAnyway={onUploadAnyway}
        onCancel={onCancel}
      />
    )
    expect(screen.getByTestId('review-older-file')).toHaveTextContent('This file’s title block reads B, issued 6 Nov: older than Revision 3 (C, 27 Nov).')
    await user.click(screen.getByRole('button', { name: 'Upload anyway' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onUploadAnyway).toHaveBeenCalledOnce()
    expect(onCancel).toHaveBeenCalledOnce()
  })
})
