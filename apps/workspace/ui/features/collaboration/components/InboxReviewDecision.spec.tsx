import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import { DocumentLifecycleError } from '@/lib/documents/lifecycle-client'
import { formatAbsoluteTime } from '@/lib/format'
import type { InboxItemView } from '@/lib/inbox/types'
import { InboxReviewDecision } from './InboxReviewDecision'

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

describe('a review asked for, decided in the inbox', () => {
  const reviewRequest: InboxItemView = {
    id: 'i-review',
    type: 'document.review_requested',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'document',
    resourceId: 'doc_1',
    anchorId: 'ver_2',
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 1,
    href: '/app/projects/p1/files?doc=doc_1',
    subject: 'Brandschutzkonzept_Wohnbau-Nord.md',
    related: null,
    excerpt: 'Bitte die Fluchtweglänge prüfen.',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: '2026-07-24T09:00:00Z',
    updatedAt: '2026-07-29T09:00:00Z',
  }

  const reviewVersion = {
    id: 'ver_2',
    documentId: 'doc_1',
    versionNumber: 2,
    state: 'in_review',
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
    render(<InboxReviewDecision item={reviewRequest} reviewClient={reviewClient()} />)

    expect(screen.getByTestId('inbox-review-approve')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-request-changes')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-reject')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-review-open')).toHaveAttribute(
      'href',
      '/app/projects/p1/files?doc=doc_1',
    )
  })

  test('approval is signed, never one click', async () => {
    const client = reviewClient()
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)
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
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)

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
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)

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

  test('approval names the stand, the acting moment and the date — like the file pane', async () => {
    render(<InboxReviewDecision item={reviewRequest} reviewClient={reviewClient()} />)
    await settleState()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-04T10:00:00Z'))
    try {
      fireEvent.click(screen.getByTestId('inbox-review-approve'))

      expect(screen.getByTestId('inbox-review-approve-as-of')).toHaveTextContent(
        `Brandschutzkonzept_Wohnbau-Nord.md · revision 2 · as of ${formatAbsoluteTime('2026-07-24T09:00:00Z', 'en')}`,
      )
      expect(screen.getByTestId('inbox-review-approve-acting').textContent).toBe(
        `Acting: ${formatAbsoluteTime('2026-08-04T10:00:00Z', 'en')}`,
      )
    } finally {
      vi.useRealTimers()
    }
  })

  test('requesting changes requires words', async () => {
    const client = reviewClient()
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)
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
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)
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

  test('a refused decision says so and keeps the entry decidable', async () => {
    const client = reviewClient({ approve: vi.fn().mockRejectedValue(new Error('403')) })
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)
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
    render(<InboxReviewDecision item={reviewRequest} reviewClient={client} />)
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
})
