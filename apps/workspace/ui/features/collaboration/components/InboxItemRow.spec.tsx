import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render as renderPlain } from '@testing-library/react'
import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { I18nProvider } from '@/i18n'

import type { InboxItemView } from '@/lib/inbox/types'
import { formatAbsoluteTime } from '@/lib/format'
import { DocumentLifecycleError } from '@/lib/documents/lifecycle-client'
import { AnnotationRequestError } from '@/lib/annotations/client'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { InboxItemRow, type InboxMarkClient } from './InboxItemRow'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import { createTranslator } from '@/i18n/translate'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { ARCHIVE_UNDO_MS } from '../hooks/use-undoable-archive'
import { PRODUCT_NAME } from '@/lib/brand'

const page = vi.hoisted(() => ({ pathname: '/', search: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => page.pathname,
  useSearchParams: () => new URLSearchParams(page.search),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const base: InboxItemView = {
  id: 'i1',
  type: 'mention.requested',
  state: 'unread',
  archived: false,
  read: false,
  actionable: true,
  resourceType: 'conversation',
  resourceId: 'c1',
  anchorId: 'm-9',
  actorName: 'Anna Weber',
  actorUserId: 'u-anna',
  count: 1,
  href: '/app/projects/p1/chat?session=c1#m-9',
  subject: 'Atrium – Rauchabschnitte',
  related: null,
  excerpt: 'Ist die Annahme richtig?',
  mentions: [],
  variant: null,
  answerIn: null,
  createdAt: '2026-07-24T09:00:00Z',
  updatedAt: '2026-07-29T09:00:00Z',
}

const item = (overrides: Partial<InboxItemView> = {}): InboxItemView => ({ ...base, ...overrides })

function expectBodyOnlyInPush(row: InboxItemView, words: string | RegExp, locale: 'de' | 'en' = 'de'): void {
  const dictionary = { collaboration: collaborationCopy.messages[locale] }
  const body = inboxItemCopy(row, createTranslator(dictionary, 'collaboration'), dictionary, locale).body ?? ''
  if (typeof words === 'string') expect(body.replaceAll('{productName}', PRODUCT_NAME)).toBe(words)
  else expect(body.replaceAll('{productName}', PRODUCT_NAME)).toMatch(words)
  expect(screen.queryByText(words)).not.toBeInTheDocument()
}

describe('InboxItemRow — registry-driven rendering (IB-6)', () => {
  test('times the row by when it last changed, not when it was created', () => {
    render(
      <InboxItemRow
        item={item({
          type: 'conversation.activity',
          count: 3,
          createdAt: '2026-07-24T09:00:00Z',
          updatedAt: '2026-07-29T09:00:00Z',
        })}
      />,
    )
    expect(document.querySelector('time')).toHaveAttribute('datetime', '2026-07-29T09:00:00Z')
  })

  test('an upload with no place to name reads its own sentence, never a stand-in subject', () => {
    const upload = { type: 'upload.completed' as const, resourceType: 'upload_batch' as const, actorName: null, actorUserId: null, excerpt: null, href: '/app/uploads/b1' }
    const { unmount } = render(<InboxItemRow item={item({ ...upload, subject: 'Wohnbau Nord' })} />)
    expect(screen.getByText('Wohnbau Nord: open the summary to see what arrived.')).toBeInTheDocument()
    unmount()

    render(<InboxItemRow item={item({ ...upload, subject: null })} />)
    expect(screen.getByText('Open the summary to see what arrived.')).toBeInTheDocument()
    expect(screen.queryByText(/Untitled/)).not.toBeInTheDocument()
  })

  test('renders a neutral row for a type this build does not know', () => {
    render(<InboxItemRow item={item({ type: 'conversation.reaction' as never })} />)
    expect(screen.getByText('Something happened')).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toBeInTheDocument()
  })

  test('a modified click does not spend the row\'s read state', () => {
    const onOpen = vi.fn()
    render(<InboxItemRow item={item()} onOpen={onOpen} />)
    const link = screen.getByRole('link')
    fireEvent.click(link, { metaKey: true })
    fireEvent.click(link, { ctrlKey: true })
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(link)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  test('a grouped row uses the many-variant of the counted title, and says who wrote last', () => {
    render(<InboxItemRow item={item({ type: 'conversation.activity', actionable: false, count: 3 })} />)
    expect(screen.getByText('3 new messages in “Atrium – Rauchabschnitte”, latest from Anna Weber')).toBeInTheDocument()
  })

  test('a read group with a spent counter does not claim one new message', () => {
    render(
      <InboxItemRow
        item={item({ type: 'conversation.activity', actionable: false, state: 'read', read: true, count: 0 })}
      />,
    )
    expect(screen.getByText('Messages in “Atrium – Rauchabschnitte”')).toBeInTheDocument()
    expect(screen.queryByText('1 new message')).not.toBeInTheDocument()
    expect(screen.queryByText(/new/i)).not.toBeInTheDocument()
  })

  test('an answered request is labelled as resolved, and its title says whose question it was', () => {
    render(<InboxItemRow item={item({ state: 'resolved' })} />)
    expect(screen.getByText('Answered')).toBeInTheDocument()
    expect(screen.getByText('Anna Weber’s question has been answered')).toBeInTheDocument()
    expect(screen.queryByText('Anna Weber asked for your input')).not.toBeInTheDocument()
  })

  test('an unread row is visually distinct from a read one', () => {
    const { container, unmount } = render(<InboxItemRow item={item()} />)
    expect(screen.getByRole('link')).toHaveClass('font-medium')
    expect(container.querySelector('[data-slot="attention-dot"]')).not.toBeNull()
    expect(container.innerHTML).not.toContain('before:w-[3px]')
    unmount()

    const { container: read } = render(<InboxItemRow item={item({ state: 'read', read: true })} />)
    expect(screen.getByRole('link')).not.toHaveClass('font-medium')
    expect(read.querySelector('[data-slot="attention-dot"]')).toBeNull()
  })
})

describe('InboxItemRow — inert items are never links (IB-13)', () => {
  const inert = item({ state: 'inert', href: null, excerpt: null, subject: null })

  test('renders no anchor at all — not an empty one, and not "#"', () => {
    render(<InboxItemRow item={inert} />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(document.querySelector('a')).toBeNull()
  })

  test('explains itself instead of vanishing', () => {
    render(<InboxItemRow item={inert} />)
    expect(screen.getByText('No longer available')).toBeInTheDocument()
    expect(screen.queryByText('You no longer have access to this.')).not.toBeInTheDocument()
    expect(screen.getByText('Anna Weber asked for your input')).toBeInTheDocument()
  })

  test('names a withheld subject "no longer available", not "untitled"', () => {
    render(<InboxItemRow item={item({ href: null, subject: null, excerpt: null })} />)

    expect(
      screen.getByText('This is no longer available to you.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('in Untitled conversation')).not.toBeInTheDocument()
  })

  test('still says "untitled" for a REACHABLE thread that genuinely has no name', () => {
    render(<InboxItemRow item={item({ subject: null })} />)

    expect(screen.getByTestId('inbox-item-place')).toHaveTextContent('Untitled conversation')
  })
})

describe('InboxItemRow — actions', () => {
  test('archive is a labelled button OUTSIDE the row link (no nested interactives)', () => {
    const onArchive = vi.fn()
    render(<InboxItemRow item={item()} onArchive={onArchive} />)

    const button = screen.getByRole('button', { name: 'Archive' })
    expect(button.closest('a')).toBeNull()
    expect(screen.getByRole('link').querySelector('button')).toBeNull()

    fireEvent.click(button)
    expect(onArchive).toHaveBeenCalledWith('i1')
  })
})

describe('InboxItemRow — a version waiting for a decision (ADR-0054)', () => {
  const reviewRequest = (overrides: Partial<InboxItemView> = {}): InboxItemView =>
    item({
      id: 'i-review',
      type: 'document.review_requested',
      resourceType: 'document',
      resourceId: 'doc_1',
      anchorId: 'ver_2',
      actorName: 'Anna Weber',
      actorUserId: 'u-anna',
      subject: 'Brandschutzkonzept_Wohnbau-Nord.md',
      excerpt: null,
      href: '/app/projects/p1/files?doc=doc_1',
      ...overrides,
    })

  test('reads as an outstanding request while it is open: its decisions are on the row', () => {
    render(<InboxItemRow item={reviewRequest()} />)
    expect(screen.getByTestId('inbox-review-actions')).toBeInTheDocument()
  })

  test('stops shouting once the decision has been taken', () => {
    const { container } = render(<InboxItemRow item={reviewRequest({ state: 'resolved' })} />)
    expect(container.querySelector('.bg-warning-subtle')).toBeNull()
  })
})

describe('InboxItemRow — inline review decisions (triage without Files)', () => {
  const reviewRequest = (overrides: Partial<InboxItemView> = {}): InboxItemView =>
    item({
      id: 'i-review',
      type: 'document.review_requested',
      resourceType: 'document',
      resourceId: 'doc_1',
      anchorId: 'ver_2',
      actorName: 'Anna Weber',
      actorUserId: 'u-anna',
      subject: 'Brandschutzkonzept_Wohnbau-Nord.md',
      excerpt: 'Bitte die Fluchtweglänge prüfen.',
      href: '/app/projects/p1/files?doc=doc_1',
      ...overrides,
    })

  const reviewVersion = {
    id: 'ver_2',
    documentId: 'doc_1',
    versionNumber: 2,
    state: 'in_review',
    archived: false,
    read: true,
    contentType: 'text/markdown',
    fileSize: 1200,
    contentHash: 'sha256:abc',
    submittedBy: 'u-anna',
    submittedAt: '2026-07-24T09:00:00Z',
    reviewedBy: null,
    reviewedAt: null,
    approvedBy: null,
    approvedAt: null,
    publishedBy: null,
    publishedAt: null,
    reviewComment: null,
    createdBy: 'u-anna',
    createdAt: '2026-07-24T09:00:00Z',
    updatedAt: '2026-07-24T09:00:00Z',
  }

  const reviewClient = (overrides: Record<string, unknown> = {}) => ({
    approve: vi.fn().mockResolvedValue({}),
    requestChanges: vi.fn().mockResolvedValue({}),
    reject: vi.fn().mockResolvedValue({}),
    getVersion: vi.fn().mockResolvedValue(reviewVersion),
    ...overrides,
  })

  const settleState = () => act(async () => {})

  test('offers the three decisions and the file beside them', () => {
    render(<InboxItemRow item={reviewRequest()} reviewClient={reviewClient()} />)

    expect(screen.getByTestId('inbox-review-approve')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-request-changes')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-reject')).toBeInTheDocument()
    expect(screen.getByText('Bitte die Fluchtweglänge prüfen.')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-open')).toHaveAttribute(
      'href',
      '/app/projects/p1/files?doc=doc_1',
    )
  })

  test('approval is signed, never one click', async () => {
    const client = reviewClient()
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)
    await settleState()

    fireEvent.click(screen.getByTestId('inbox-review-approve'))
    expect(client.approve).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(screen.getByTestId('inbox-review-approve-as-of')).toHaveTextContent('revision 2'),
    )
    const send = screen.getByTestId('inbox-review-approve-send')
    expect(send).toBeDisabled()

    fireEvent.click(screen.getByRole('checkbox', { name: 'I approve this revision' }))
    expect(send).toBeEnabled()
    fireEvent.click(send)

    expect(client.approve).toHaveBeenCalledWith('doc_1', 'ver_2', undefined, 'sha256:abc')
    expect(await screen.findByTestId('inbox-review-decided')).toBeInTheDocument()
    expect(screen.queryByTestId('inbox-review-approve')).not.toBeInTheDocument()
  })

  test('approval waits for the STAND: no Fassung number, no signature', async () => {
    const client = reviewClient({ getVersion: vi.fn().mockReturnValue(new Promise(() => {})) })
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)

    fireEvent.click(screen.getByTestId('inbox-review-approve'))
    expect(screen.getByTestId('inbox-review-approve-as-of')).toHaveTextContent('…')
    fireEvent.click(screen.getByRole('checkbox', { name: 'I approve this revision' }))
    expect(screen.getByTestId('inbox-review-approve-send')).toBeDisabled()
    expect(client.approve).not.toHaveBeenCalled()
  })

  test('a failed STAND read says so, blocks the signature, and retries', async () => {
    const client = reviewClient({
      getVersion: vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(reviewVersion),
    })
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)

    fireEvent.click(screen.getByTestId('inbox-review-approve'))
    expect(await screen.findByTestId('inbox-review-stand-failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'I approve this revision' }))
    expect(screen.getByTestId('inbox-review-approve-send')).toBeDisabled()
    expect(client.approve).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('inbox-review-stand-retry'))

    await waitFor(() =>
      expect(screen.getByTestId('inbox-review-approve-as-of')).toHaveTextContent('revision 2'),
    )
    expect(screen.queryByTestId('inbox-review-stand-failed')).toBeNull()
    expect(screen.getByTestId('inbox-review-approve-send')).toBeEnabled()
  })

  test('approval names the stand, the actor, the acting moment and the date — like the file pane', async () => {
    render(<InboxItemRow item={reviewRequest()} reviewClient={reviewClient()} />)
    await settleState()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-04T10:00:00Z'))
    try {
      fireEvent.click(screen.getByTestId('inbox-review-approve'))

      expect(screen.getByTestId('inbox-review-approve-as-of')).toHaveTextContent(
        `Brandschutzkonzept_Wohnbau-Nord.md · revision 2 · as of ${formatAbsoluteTime('2026-07-24T09:00:00Z', 'en')}`,
      )
      expect(
        screen.getByText('Anna Weber asked you to review Brandschutzkonzept_Wohnbau-Nord.md'),
      ).toBeInTheDocument()
      expect(screen.getByTestId('inbox-review-approve-acting').textContent).toBe(
        `Acting: ${formatAbsoluteTime('2026-08-04T10:00:00Z', 'en')}`,
      )
    } finally {
      vi.useRealTimers()
    }
  })

  test('requesting changes requires words', async () => {
    const client = reviewClient()
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)
    await settleState()

    fireEvent.click(screen.getByTestId('inbox-review-request-changes'))
    await waitFor(() => expect(client.getVersion).toHaveBeenCalled())
    const send = screen.getByTestId('inbox-review-comment-send')
    expect(send).toBeDisabled()
    expect(client.requestChanges).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Die Fluchtweglänge fehlt.' },
    })
    fireEvent.click(send)

    await waitFor(() =>
      expect(client.requestChanges).toHaveBeenCalledWith(
        'doc_1',
        'ver_2',
        'Die Fluchtweglänge fehlt.',
        undefined,
        'sha256:abc',
      ),
    )
    expect(await screen.findByTestId('inbox-review-decided')).toBeInTheDocument()
  })

  test('rejecting requires a reason', async () => {
    const client = reviewClient()
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)
    await settleState()

    fireEvent.click(screen.getByTestId('inbox-review-reject'))
    await waitFor(() => expect(client.getVersion).toHaveBeenCalled())
    expect(screen.getByText('Reason for rejection')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Falsches Gebäude.' },
    })
    fireEvent.click(screen.getByTestId('inbox-review-comment-send'))

    await waitFor(() =>
      expect(client.reject).toHaveBeenCalledWith('doc_1', 'ver_2', 'Falsches Gebäude.', 'sha256:abc'),
    )
    expect(await screen.findByTestId('inbox-review-decided')).toBeInTheDocument()
  })

  test('a refused decision says so and keeps the row decidable', async () => {
    const client = reviewClient({ approve: vi.fn().mockRejectedValue(new Error('403')) })
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)
    await settleState()

    fireEvent.click(screen.getByTestId('inbox-review-approve'))
    expect(await screen.findByTestId('inbox-review-approve-as-of')).toHaveTextContent('revision 2')
    fireEvent.click(screen.getByRole('checkbox', { name: 'I approve this revision' }))
    fireEvent.click(screen.getByTestId('inbox-review-approve-send'))

    expect(await screen.findByTestId('inbox-review-failed')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-failed')).toHaveClass('text-error')
    expect(screen.getByTestId('inbox-review-approve-confirm')).toBeInTheDocument()
  })

  test('a stale STAND surfaces distinctly, with the file as the way back', async () => {
    const client = reviewClient({
      approve: vi
        .fn()
        .mockRejectedValue(new DocumentLifecycleError(409, 'CONFLICT', 'state changed')),
    })
    render(<InboxItemRow item={reviewRequest()} reviewClient={client} />)
    await settleState()

    fireEvent.click(screen.getByTestId('inbox-review-approve'))
    expect(await screen.findByTestId('inbox-review-approve-as-of')).toHaveTextContent('revision 2')
    fireEvent.click(screen.getByRole('checkbox', { name: 'I approve this revision' }))
    fireEvent.click(screen.getByTestId('inbox-review-approve-send'))

    expect(await screen.findByTestId('inbox-review-stale')).toBeInTheDocument()
    expect(screen.queryByTestId('inbox-review-failed')).not.toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-reload')).toHaveAttribute(
      'href',
      '/app/projects/p1/files?doc=doc_1',
    )
    expect(screen.getByTestId('inbox-review-approve-confirm')).toBeInTheDocument()
  })

  test('no inline decisions once the round is settled, unreachable, or anchorless', () => {
    const { unmount } = render(
      <InboxItemRow item={reviewRequest({ state: 'resolved' })} reviewClient={reviewClient()} />,
    )
    expect(screen.queryByTestId('inbox-review-actions')).not.toBeInTheDocument()
    unmount()

    render(
      <InboxItemRow
        item={reviewRequest({ state: 'inert', href: null })}
        reviewClient={reviewClient()}
      />,
    )
    expect(screen.queryByTestId('inbox-review-actions')).not.toBeInTheDocument()
  })

  test('no inline decisions without a version anchor, a Fassung name, or on other types', () => {
    const { unmount } = render(
      <InboxItemRow item={reviewRequest({ anchorId: null })} reviewClient={reviewClient()} />,
    )
    expect(screen.queryByTestId('inbox-review-actions')).not.toBeInTheDocument()
    unmount()

    const { unmount: unmountSecond } = render(
      <InboxItemRow item={reviewRequest({ subject: null })} reviewClient={reviewClient()} />,
    )
    expect(screen.queryByTestId('inbox-review-actions')).not.toBeInTheDocument()
    unmountSecond()

    render(<InboxItemRow item={item()} reviewClient={reviewClient()} />)
    expect(screen.queryByTestId('inbox-review-actions')).not.toBeInTheDocument()
  })
})
describe('InboxItemRow — a row whose target is a document', () => {
  const reviewRequest = (overrides: Partial<InboxItemView> = {}): InboxItemView =>
    item({
      type: 'document.review_requested',
      resourceType: 'document',
      resourceId: 'doc-7',
      anchorId: 'ver-7',
      href: '/app/projects/p1/files?doc=doc-7',
      subject: 'Befund Fluchtwege',
      excerpt: null,
      ...overrides,
    })

  test('offers nothing for an Archiv document, which has no project chat', () => {
    render(<InboxItemRow item={reviewRequest({ href: '/app/office-shelf?doc=doc-7' })} />)
    expect(screen.queryByTestId('discuss-document')).not.toBeInTheDocument()
  })
})

describe('InboxItemRow — a new Fassung (document.new_revision)', () => {
  const newRevision = (overrides: Partial<InboxItemView> = {}) =>
    item({
      type: 'document.new_revision',
      state: 'unread',
      archived: false,
      read: false,
      actionable: false,
      resourceType: 'document',
      resourceId: 'doc-b',
      anchorId: 'doc-a',
      actorName: 'Anna Weber',
      actorUserId: 'u-anna',
      href: '/app/projects/p1/files?doc=doc-b',
      subject: 'Grundriss EG A',
      related: 'Grundriss EG B',
      excerpt: 'Wand im EG verschoben.',
      ...overrides,
    })

  test('offers „Compare revisions" first, opening the newer document with the comparison against the older', () => {
    const onOpen = vi.fn()
    render(<InboxItemRow item={newRevision()} onOpen={onOpen} />)
    const compare = screen.getByTestId('inbox-compare-revisions')
    expect(compare).toHaveAttribute('href', '/app/projects/p1/files?doc=doc-b&compare=doc-a')
    expect(compare).toHaveAccessibleName('Compare the new and the older revision of “Grundriss EG A”')
    const discuss = screen.getByTestId('discuss-document')
    expect(compare.compareDocumentPosition(discuss) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(compare)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  test('says how many open marks the new Fassung leaves to check, and from which Fassung', () => {
    const same = { related: null, resourceId: 'doc-a', anchorId: 'ver-3', excerpt: null }
    const de = (row: InboxItemView) =>
      renderPlain(
        <I18nProvider initialLocale="de" fixedLocale>
          <InboxItemRow item={row} />
        </I18nProvider>,
      )
    const many = de(newRevision({ ...same, variant: 'marks', openMarks: 4, marksRevision: 2 }))
    expect(screen.getByText('4 offene Anmerkungen aus Fassung 2 prüfen')).toBeInTheDocument()

    expect(screen.queryByTestId('inbox-item-open-marks')).not.toBeInTheDocument()
    many.unmount()

    const earlier = newRevision({ variant: 'mark_earlier', openMarks: 1, marksRevision: null })
    de(earlier)
    expect(screen.getByTestId('inbox-item-open-marks')).toHaveTextContent('1 offene Anmerkung')
    expectBodyOnlyInPush(earlier, '1 offene Anmerkung aus der vorigen Fassung prüfen')
    expect(screen.getByTestId('inbox-item-excerpt')).toHaveTextContent('Wand im EG verschoben.')
  })

  test('a same-name version has no second document, so nothing to lay side by side', () => {
    render(<InboxItemRow item={newRevision({ related: null, resourceId: 'doc-a', anchorId: 'ver-2', excerpt: null })} />)
    expect(screen.getByText('Anna Weber uploaded a new revision of “Grundriss EG A”')).toBeInTheDocument()
    expect(screen.queryByText(/Grundriss EG B/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-compare-revisions')).not.toBeInTheDocument()
  })

  test('a row the reader can no longer reach names neither document and is not a link', () => {
    render(<InboxItemRow item={newRevision({ href: null, subject: null, related: null, excerpt: null })} />)
    expect(screen.queryByText(/Grundriss EG/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('InboxItemRow — what the agent did, in the reader’s words', () => {
  const onMark = (overrides: Partial<InboxItemView> = {}) =>
    item({
      type: 'agent.work_done',
      state: 'unread',
      archived: false,
      read: false,
      actionable: false,
      resourceType: 'document',
      resourceId: 'doc-eg',
      anchorId: 'mark-4',
      actorName: null,
      actorUserId: null,
      href: '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4',
      subject: 'Grundriss EG',
      related: '4',
      excerpt: 'Türbreite prüfen',
      variant: null,
      ...overrides,
    })

  const german = (row: InboxItemView) =>
    renderPlain(
      <I18nProvider initialLocale="de" fixedLocale>
        <InboxItemRow item={row} />
      </I18nProvider>,
    )

  test('without a document name it still names the mark, never „Chat ohne Titel“', () => {
    german(onMark({ subject: null }))
    expect(screen.getByText(`${PRODUCT_NAME} hat Anmerkung 4 für Sie bearbeitet`)).toBeInTheDocument()
    expect(screen.queryByText(/Chat ohne Titel/)).not.toBeInTheDocument()
  })

  test.each([
    ['budget', /Das Nutzungsbudget ist aufgebraucht\..*Organisation → Nutzung & Budgets/],
    ['busy', new RegExp(String.raw`${PRODUCT_NAME} kam nicht rechtzeitig dazu.*später noch einmal`)],
    ['access', new RegExp(String.raw`${PRODUCT_NAME} konnte sich nicht in Ihrem Namen anmelden\.`)],
    ['error', /Die Bearbeitung brach ab, bevor eine Antwort da war\./],
  ] as const)('a failure says why (%s) and what the reader can do', (variant, body) => {
    german(onMark({ type: 'agent.work_failed', variant }))
    expect(screen.getByText(`${PRODUCT_NAME} konnte Anmerkung 4 in „Grundriss EG“ nicht bearbeiten`)).toBeInTheDocument()
    expect(screen.getByText(body)).toBeInTheDocument()
  })

  test('a failure stored before the reason was kept reads the general sentence', () => {
    german(onMark({ type: 'agent.work_failed', variant: null }))
    expect(
      screen.getByText(`Öffnen Sie die Anmerkung: Bitten Sie ${PRODUCT_NAME} noch einmal darum oder bearbeiten Sie sie selbst.`),
    ).toBeInTheDocument()
  })

  test('a variant the build has no words for reads the type’s general wording', () => {
    german(onMark({ type: 'agent.work_failed', variant: 'quota_from_the_future' }))
    expect(screen.getByText(`${PRODUCT_NAME} konnte Anmerkung 4 in „Grundriss EG“ nicht bearbeiten`)).toBeInTheDocument()
    expect(screen.getByText(new RegExp(String.raw`Bitten Sie ${PRODUCT_NAME} noch einmal darum oder bearbeiten Sie sie selbst`))).toBeInTheDocument()
  })

  test('a redacted row names neither the mark nor why', () => {
    german(onMark({ type: 'agent.work_failed', href: null, subject: null, related: null, excerpt: null, variant: null }))
    expect(screen.getByText(`${PRODUCT_NAME} konnte eine Anmerkung nicht bearbeiten`)).toBeInTheDocument()
    expect(screen.getByText('Das ist für Sie nicht mehr verfügbar.')).toBeInTheDocument()
  })
})

describe('InboxItemRow — a colleague’s work on a mark, in the reader’s words', () => {
  const onMark = (overrides: Partial<InboxItemView> = {}) =>
    item({
      type: 'annotation.assigned_to_you',
      state: 'unread',
      archived: false,
      read: false,
      actionable: true,
      resourceType: 'document',
      resourceId: 'doc-eg',
      anchorId: 'mark-4',
      actorName: 'Anna Weber',
      actorUserId: 'u-anna',
      href: '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4',
      subject: 'Grundriss EG',
      related: '4',
      excerpt: 'Türbreite prüfen',
      variant: 'person',
      ...overrides,
    })

  const german = (row: InboxItemView) =>
    renderPlain(
      <I18nProvider initialLocale="de" fixedLocale>
        <InboxItemRow item={row} />
      </I18nProvider>,
    )

  test('says by when the Zuständige is responsible, when the mark has a date', () => {
    german(onMark({ dueOn: '2026-10-24' }))
    expect(screen.getByTestId('inbox-item-due')).toHaveTextContent('Frist 24.10.2026')
    expectBodyOnlyInPush(
      onMark({ dueOn: '2026-10-24' }),
      'Sie sind dafür zuständig, bis 24. Okt. 2026. Antworten Sie im Verlauf oder erledigen Sie die Anmerkung.',
    )
  })

  test('the daily reminder says the date is near, then that it has passed, in the same row', () => {
    const reminder = { actorName: null, actorUserId: null, dueOn: '2026-10-18' }
    const soon = german(onMark({ ...reminder, variant: 'due_soon' }))
    expect(screen.getByText('Anmerkung 4 in „Grundriss EG“ ist am 18. Okt. 2026 fällig')).toBeInTheDocument()
    soon.unmount()

    german(onMark({ ...reminder, variant: 'overdue' }))
    expect(screen.getByText('Anmerkung 4 in „Grundriss EG“ war am 18. Okt. 2026 fällig')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-item-due')).toHaveTextContent('Überfällig')
    expectBodyOnlyInPush(onMark({ ...reminder, variant: 'overdue' }), /die Frist ist abgelaufen/)
  })

  test('counts replies on one mark in one row, and reads a read row without „neu“', () => {
    const reply = { type: 'annotation.activity' as const, actionable: false, variant: 'reply', excerpt: 'Ist bestellt.' }
    const { unmount } = german(onMark({ ...reply, count: 1 }))
    expect(screen.getByText('Anna Weber hat zu Anmerkung 4 in „Grundriss EG“ geantwortet')).toBeInTheDocument()
    unmount()

    const many = german(onMark({ ...reply, count: 3 }))
    expect(screen.getByText('3 neue Antworten zu Anmerkung 4 in „Grundriss EG“, zuletzt von Anna Weber')).toBeInTheDocument()
    many.unmount()

    const noName = german(onMark({ ...reply, count: 3, subject: null }))
    expect(screen.getByText('3 neue Antworten zu Anmerkung 4, zuletzt von Anna Weber')).toBeInTheDocument()
    noName.unmount()

    const agentRow = german(onMark({ ...reply, count: 1, actorName: null, actorUserId: null }))
    expect(screen.getByText('Neue Antwort zu Anmerkung 4 in „Grundriss EG“')).toBeInTheDocument()
    agentRow.unmount()

    german(onMark({ ...reply, state: 'read', read: true, count: 0 }))
    expect(screen.getByText('Antworten zu Anmerkung 4 in „Grundriss EG“')).toBeInTheDocument()
  })

  test('quotes the mention as the thread’s chip, louder for the reader, and a name only typed as text', () => {
    renderPlain(
      <I18nProvider initialLocale="de" fixedLocale>
        <InboxItemRow
          viewerId="u-miriam"
          item={onMark({
            type: 'annotation.mentioned',
            variant: null,
            excerpt: '@Miriam Hofer und @Jakob Huber, bitte mit @Max prüfen',
            mentions: [
              { targetId: 'u-miriam', display: 'Miriam Hofer' },
              { targetId: 'u-jakob', display: 'Jakob Huber' },
            ],
          })}
        />
      </I18nProvider>,
    )
    const excerpt = screen.getByTestId('inbox-item-excerpt')
    const chips = within(excerpt).getAllByTestId('mention-chip')
    expect(chips.map((chip) => [chip.textContent, chip.getAttribute('data-mention-me')])).toEqual([
      ['@Miriam Hofer', 'true'],
      ['@Jakob Huber', 'false'],
    ])
    expect(excerpt).toHaveTextContent('@Miriam Hofer und @Jakob Huber, bitte mit @Max prüfen')
  })
})

describe('InboxItemRow — a row about a mark acts on the mark', () => {
  const markRow = (overrides: Partial<InboxItemView> = {}) =>
    item({
      type: 'annotation.assigned_to_you',
      state: 'unread',
      archived: false,
      read: false,
      actionable: true,
      resourceType: 'document',
      resourceId: 'doc-eg',
      anchorId: 'mark-4',
      actorName: 'Anna Weber',
      actorUserId: 'u-anna',
      href: '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4',
      subject: 'Grundriss EG',
      related: '4',
      excerpt: 'Türbreite prüfen',
      variant: null,
      answerIn: 'row',
      ...overrides,
    })

  const answered = (wake: 'none' | 'off' | 'queued', mentions: Array<{ targetId: string; display: string }> = []) =>
    ({ annotation: { replies: [{ id: 'reply-1', mentions }] }, replyId: 'reply-1', wake }) as never

  const client = (overrides: Partial<InboxMarkClient> = {}): InboxMarkClient => ({
    reply: vi.fn(async () => answered('none')),
    update: vi.fn(async () => ({}) as never),
    ...overrides,
  })

  const JAKOB = { userId: 'u-jakob', name: 'Jakob Huber', email: null, profilePictureUrl: null }
  const pickerOption = (targetId: string): HTMLElement => {
    const row = screen
      .getAllByTestId('mention-option')
      .find((option) => option.getAttribute('data-target-id') === targetId)
    if (!row) throw new Error(`no picker row for ${targetId}`)
    return row
  }

  const candidates = () =>
    server.use(http.get('/api/assignments/:type/:id/candidates', () => HttpResponse.json({ candidates: [JAKOB] })))

  test('opens the mark from the row itself, marks the row read, and offers no chat about the document', () => {
    const onOpen = vi.fn()
    render(<InboxItemRow item={markRow()} onOpen={onOpen} />)
    const open = screen.getByTestId('inbox-item-link')
    expect(open).toHaveAttribute('href', '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4')
    expect(screen.queryByTestId('inbox-open-mark')).not.toBeInTheDocument()
    expect(screen.queryByTestId('discuss-document')).not.toBeInTheDocument()
    fireEvent.click(open)
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }))
  })

  test('a row about several new marks opens the review at the newest, from the row', () => {
    render(<InboxItemRow item={markRow({ type: 'annotation.activity', variant: 'created', count: 15, answerIn: null, actionable: false })} />)
    expect(screen.getByTestId('inbox-item-link')).toHaveAttribute('href', '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4')
    expect(screen.queryByTestId('inbox-open-mark')).not.toBeInTheDocument()
  })

  test('opens the mark with the Postfach as the page to return to, so closing the review comes back here', () => {
    page.pathname = '/app/inbox'
    page.search = 'filter=unread'
    try {
      render(<InboxItemRow item={markRow()} />)
      const back = encodeURIComponent('/app/inbox?filter=unread')
      expect(screen.getByTestId('inbox-item-link')).toHaveAttribute(
        'href',
        `/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4&back=${back}`
      )
    } finally {
      page.pathname = '/'
      page.search = ''
    }
  })

  test('answers an assigned mark through the annotations client, and the answered row is read', async () => {
    const marks = client()
    const onOpen = vi.fn()
    render(<InboxItemRow item={markRow()} onOpen={onOpen} markClient={marks} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    fireEvent.change(screen.getByLabelText('Your reply to annotation 4'), { target: { value: '  Ist bestellt.  ' } })
    fireEvent.click(screen.getByTestId('inbox-mark-reply-box-send'))
    await waitFor(() => expect(screen.getByTestId('inbox-mark-outcome')).toHaveTextContent('Reply sent.'))
    expect(marks.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', { body: 'Ist bestellt.' })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  test('answers a mention in the mark’s thread from the row, and offers no resolving: being asked is not being responsible', async () => {
    const marks = client()
    render(<InboxItemRow item={markRow({ type: 'annotation.mentioned' })} markClient={marks} />)
    expect(screen.queryByTestId('inbox-mark-resolve')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    fireEvent.change(screen.getByLabelText('Your reply to annotation 4'), { target: { value: 'Passt.' } })
    fireEvent.click(screen.getByTestId('inbox-mark-reply-box-send'))
    await waitFor(() => expect(marks.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', { body: 'Passt.' }))
  })

  describe('„Resolve“ holds its write for the undo window', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    const settle = () => act(async () => {})

    test('says it at once, offers „Undo“ while the row stays, and writes only when the window ends', async () => {
      const marks = client()
      const { rerender } = render(<InboxItemRow item={markRow()} markClient={marks} />)
      fireEvent.click(screen.getByTestId('inbox-mark-resolve'))

      expect(screen.getByTestId('inbox-mark-outcome')).toHaveTextContent('Marked as resolved. Undo')
      expect(marks.update).not.toHaveBeenCalled()
      rerender(<InboxItemRow item={markRow({ state: 'read', read: true })} markClient={marks} />)
      expect(screen.getByTestId('inbox-mark-undo')).toBeEnabled()
      act(() => {
        vi.advanceTimersByTime(ARCHIVE_UNDO_MS - 1)
      })
      expect(marks.update).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(1)
      })
      await settle()
      expect(marks.update).toHaveBeenCalledTimes(1)
      expect(marks.update).toHaveBeenCalledWith('doc-eg', 'mark-4', { status: 'resolved', expectedStatus: 'open' })
      expect(screen.getByTestId('inbox-mark-outcome')).toHaveTextContent('Marked as resolved.')
      expect(screen.queryByTestId('inbox-mark-undo')).not.toBeInTheDocument()
    })

    test('„Undo“ inside the window writes nothing, and the focus follows the control that took the pressed one’s place', async () => {
      const marks = client()
      render(<InboxItemRow item={markRow()} markClient={marks} />)
      screen.getByTestId('inbox-mark-resolve').focus()
      fireEvent.click(screen.getByTestId('inbox-mark-resolve'))
      expect(screen.getByTestId('inbox-mark-undo')).toHaveFocus()

      fireEvent.click(screen.getByTestId('inbox-mark-undo'))
      expect(screen.queryByTestId('inbox-mark-outcome')).not.toBeInTheDocument()
      expect(screen.getByTestId('inbox-mark-resolve')).toHaveFocus()
      act(() => {
        vi.advanceTimersByTime(ARCHIVE_UNDO_MS * 2)
      })
      await settle()
      expect(marks.update).not.toHaveBeenCalled()
    })

    test('gives the focus to the outcome line once the window ends with the write, never to the page', async () => {
      const marks = client()
      render(<InboxItemRow item={markRow()} markClient={marks} />)
      screen.getByTestId('inbox-mark-resolve').focus()
      fireEvent.click(screen.getByTestId('inbox-mark-resolve'))
      expect(screen.getByTestId('inbox-mark-undo')).toHaveFocus()

      act(() => {
        vi.advanceTimersByTime(ARCHIVE_UNDO_MS)
      })
      await settle()
      expect(marks.update).toHaveBeenCalledTimes(1)
      expect(screen.queryByTestId('inbox-mark-resolve')).not.toBeInTheDocument()
      expect(screen.getByTestId('inbox-mark-outcome')).toHaveFocus()
    })

    test('says so in the row’s own words when the write that finally goes finds the mark moved', async () => {
      const marks = client({
        update: vi.fn(async () => {
          throw new AnnotationRequestError(409, 'CONFLICT', 'moved')
        }),
      })
      render(<InboxItemRow item={markRow()} markClient={marks} />)
      fireEvent.click(screen.getByTestId('inbox-mark-resolve'))
      act(() => {
        vi.advanceTimersByTime(ARCHIVE_UNDO_MS)
      })
      await settle()

      expect(marks.update).toHaveBeenCalledWith('doc-eg', 'mark-4', { status: 'resolved', expectedStatus: 'open' })
      expect(screen.getByTestId('inbox-mark-outcome')).toHaveTextContent(/Someone changed the annotation first/)
      expect(screen.getByTestId('inbox-mark-outcome')).toHaveAttribute('role', 'alert')
      expect(screen.queryByTestId('inbox-mark-undo')).not.toBeInTheDocument()
    })

    test('sends a held write when the row goes', () => {
      const marks = client()
      const { unmount } = render(<InboxItemRow item={markRow()} markClient={marks} />)
      fireEvent.click(screen.getByTestId('inbox-mark-resolve'))
      unmount()
      expect(marks.update).toHaveBeenCalledWith('doc-eg', 'mark-4', { status: 'resolved', expectedStatus: 'open' })
    })
  })

  test('answers the agent’s question, but does not resolve the mark for it', () => {
    render(<InboxItemRow item={markRow({ type: 'agent.asks_you', actorName: null, actorUserId: null })} markClient={client()} />)
    expect(screen.getByTestId('inbox-mark-reply')).toBeInTheDocument()
    expect(screen.queryByTestId('inbox-mark-resolve')).not.toBeInTheDocument()
  })

  test('offers neither answering nor resolving when the server says the reader may not answer the mark', () => {
    render(<InboxItemRow item={markRow({ answerIn: null })} markClient={client()} />)
    expect(screen.getByTestId('inbox-item-link')).toBeInTheDocument()
    expect(screen.queryByTestId('inbox-mark-reply')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-mark-resolve')).not.toBeInTheDocument()
  })

  test('leads the agent’s question to the review when the answer must be asked from there, and claims no answer here', () => {
    render(
      <InboxItemRow
        item={markRow({ type: 'agent.asks_you', actorName: null, actorUserId: null, answerIn: 'review' })}
        markClient={client()}
      />,
    )
    const open = screen.getByTestId('inbox-open-mark')
    expect(open).toHaveTextContent('Answer in the document')
    expect(open).toHaveAttribute('href', '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4')
    expect(screen.queryByTestId('inbox-mark-reply')).not.toBeInTheDocument()
  })

  test('says how to reach the agent when an answer sent from the row met a wake rule nothing acts on', async () => {
    const marks = client({ reply: vi.fn(async () => answered('off')) })
    render(<InboxItemRow item={markRow()} markClient={marks} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    fireEvent.change(screen.getByLabelText('Your reply to annotation 4'), { target: { value: 'Ist bestellt.' } })
    fireEvent.click(screen.getByTestId('inbox-mark-reply-box-send'))
    await waitFor(() =>
      expect(screen.getByTestId('inbox-mark-outcome')).toHaveTextContent(`${PRODUCT_NAME} reads it only once you ask it with @${PRODUCT_NAME} in the document.`),
    )
  })

  test('sends on Enter and breaks the line on Shift+Enter, as the thread does', async () => {
    const marks = client()
    render(<InboxItemRow item={markRow()} markClient={marks} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    const box = screen.getByLabelText('Your reply to annotation 4')
    await userEvent.type(box, 'Ist bestellt.{Shift>}{Enter}{/Shift}Lieferung Freitag.')
    expect(marks.reply).not.toHaveBeenCalled()
    await userEvent.type(box, '{Enter}')
    await waitFor(() =>
      expect(marks.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', { body: 'Ist bestellt.\nLieferung Freitag.' }),
    )
    expect(await screen.findByTestId('inbox-mark-outcome')).toHaveTextContent('Reply sent.')
    expect(screen.queryByTestId('inbox-mark-reply-form')).not.toBeInTheDocument()
  })

  test('gives the focus back to „Reply“ when the answer box is sent or let go, never to the page', async () => {
    const marks = client()
    const user = userEvent.setup()
    render(<InboxItemRow item={markRow()} markClient={marks} />)

    await user.click(screen.getByTestId('inbox-mark-reply'))
    expect(screen.getByLabelText('Your reply to annotation 4')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.getByTestId('inbox-mark-reply')).toHaveFocus()

    await user.click(screen.getByTestId('inbox-mark-reply'))
    await user.click(screen.getByTestId('inbox-mark-reply-cancel'))
    expect(screen.getByTestId('inbox-mark-reply')).toHaveFocus()

    await user.click(screen.getByTestId('inbox-mark-reply'))
    await user.type(screen.getByLabelText('Your reply to annotation 4'), 'Ist bestellt.{Enter}')
    expect(await screen.findByTestId('inbox-mark-outcome')).toHaveTextContent('Reply sent.')
    expect(screen.getByTestId('inbox-mark-reply')).toHaveFocus()
  })

  test('mentions a colleague who may open the document, with whom it picked, and says whom the server did not tell', async () => {
    candidates()
    const marks = client({ reply: vi.fn(async () => answered('none')) })
    render(<InboxItemRow item={markRow()} markClient={marks} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    const box = screen.getByLabelText('Your reply to annotation 4')
    await userEvent.type(box, '@Ja')
    await userEvent.click(await waitFor(() => pickerOption('u-jakob')))
    await userEvent.type(box, 'bitte prüfen{Enter}')
    await waitFor(() =>
      expect(marks.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', {
        body: '@Jakob Huber bitte prüfen',
        mentions: [{ targetId: 'u-jakob', display: 'Jakob Huber' }],
      }),
    )
    expect(await screen.findByTestId('inbox-mark-outcome')).toHaveTextContent('Jakob Huber was not told.')
  })

  test('offers the agent where events wake it, and sends it as the reply’s flag', async () => {
    candidates()
    const marks = client({ reply: vi.fn(async () => answered('queued', [{ targetId: 'agent:core', display: PRODUCT_NAME }])) })
    render(<InboxItemRow item={markRow({ pilotiWakes: true })} markClient={marks} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    fireEvent.click(screen.getByTestId('inbox-mark-reply-box-mention'))
    const box = screen.getByLabelText('Your reply to annotation 4')
    await userEvent.type(box, 'stimmt das?{Enter}')
    await waitFor(() =>
      expect(marks.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', {
        body: `@${PRODUCT_NAME} stimmt das?`,
        addressesPiloti: true,
        mentions: [{ targetId: 'agent:core', display: PRODUCT_NAME }],
      }),
    )
  })

  test('offers no agent mention where nothing would wake it', async () => {
    candidates()
    render(<InboxItemRow item={markRow({ pilotiWakes: false })} markClient={client()} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    expect(screen.queryByTestId('inbox-mark-reply-box-mention')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Your reply to annotation 4'), '@')
    await waitFor(() => pickerOption('u-jakob'))
    expect(screen.getAllByTestId('mention-option').map((row) => row.getAttribute('data-target-id'))).toEqual(['u-jakob'])
  })

  test('keeps the words and says the row’s failure when the answer did not go', async () => {
    const marks = client({
      reply: vi.fn(async () => {
        throw new AnnotationRequestError(500, 'INTERNAL', 'boom')
      }),
    })
    render(<InboxItemRow item={markRow()} markClient={marks} />)
    fireEvent.click(screen.getByTestId('inbox-mark-reply'))
    const box = screen.getByLabelText('Your reply to annotation 4')
    await userEvent.type(box, 'Ist bestellt.{Enter}')
    expect(await screen.findByText('That did not work. Nothing has changed.')).toBeInTheDocument()
    expect(box).toHaveValue('Ist bestellt.')
  })

  test('a resolved or redacted mark row offers no answer', () => {
    const { unmount } = render(<InboxItemRow item={markRow({ state: 'resolved' })} markClient={client()} />)
    expect(screen.queryByTestId('inbox-mark-reply')).not.toBeInTheDocument()
    unmount()
    render(<InboxItemRow item={markRow({ state: 'inert', href: null })} markClient={client()} />)
    expect(screen.queryByTestId('inbox-open-mark')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-mark-reply')).not.toBeInTheDocument()
  })
})

describe('InboxItemRow — who and what at a glance', () => {
  test('leaves the project out of a redacted row', () => {
    render(<InboxItemRow item={item({ state: 'inert', href: null, projectName: 'Wohnanlage Linzer Straße' })} />)
    expect(screen.queryByTestId('inbox-item-project')).not.toBeInTheDocument()
  })
})

describe('InboxItemRow — the row’s menu', () => {
  test('offers no “mark unread” on an archived row, which the server would not change', async () => {
    const user = userEvent.setup()
    render(
      <InboxItemRow item={item({ state: 'archived', read: true, archived: true })} onMarkUnread={vi.fn()} onUnarchive={vi.fn()} />,
    )
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await screen.findByTestId('inbox-unarchive')
    expect(screen.queryByTestId('inbox-mark-unread')).toBeNull()
  })

  test('an archived row is restored, not archived again', async () => {
    const user = userEvent.setup()
    const onArchive = vi.fn()
    const onUnarchive = vi.fn()
    render(<InboxItemRow item={item({ state: 'archived', archived: true })} onArchive={onArchive} onUnarchive={onUnarchive} />)
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(await screen.findByTestId('inbox-unarchive'))
    expect(onUnarchive).toHaveBeenCalledWith('i1')
    expect(onArchive).not.toHaveBeenCalled()
  })
})

describe('InboxItemRow — an archived row whose target went away', () => {
  test('is restored, never archived again: archived is its own fact, not its state', async () => {
    const user = userEvent.setup()
    const onArchive = vi.fn()
    const onUnarchive = vi.fn()
    render(
      <InboxItemRow
        item={item({ state: 'inert', archived: true, href: null, subject: null, excerpt: null })}
        onArchive={onArchive}
        onUnarchive={onUnarchive}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.queryByTestId('inbox-archive-menu')).not.toBeInTheDocument()
    await user.click(await screen.findByTestId('inbox-unarchive'))
    expect(onUnarchive).toHaveBeenCalledWith('i1')
  })
})
