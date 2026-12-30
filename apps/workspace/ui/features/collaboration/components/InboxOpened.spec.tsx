import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { http, HttpResponse } from 'msw'
import { act, render, screen, waitFor } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { PRODUCT_NAME } from '@/lib/brand'
import { server } from '@/mocks/server'
import { annotationReplyViewSchema, type AnnotationReplyView, type AnnotationView } from '@/lib/annotations/types'
import type { InboxItemView } from '@/lib/inbox/types'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
import type { InboxIssueClient } from '../hooks/use-inbox-issue'
import type { InboxMarkClient } from '../hooks/use-mark-answer'
import { InboxOpened, type InboxOpenedProps } from './InboxOpened'

vi.mock('sonner', () => ({ toast: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/app/inbox',
  useSearchParams: () => new URLSearchParams('item=i1'),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('@/features/knowledge/components/page-region-thumbnail', () => ({
  PageRegionThumbnail: ({ place }: { place: PagePlace }) => (
    <span data-testid="inbox-mark-crop" data-document={place.document.id} data-page={place.page} data-region={place.region?.join(',')} />
  ),
}))

const HREF = '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4'

const entry = (overrides: Partial<InboxItemView> = {}): InboxItemView => ({
  id: 'i1',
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
  count: 1,
  href: HREF,
  subject: 'Grundriss EG',
  projectName: 'Wohnbau Linzer Straße',
  related: '4',
  excerpt: 'Türbreite prüfen',
  mentions: [],
  variant: null,
  answerIn: 'row',
  createdAt: '2026-10-29T08:00:00Z',
  updatedAt: '2026-10-29T08:00:00Z',
  ...overrides,
})

const reply = (id: string, body: string, overrides: Partial<AnnotationReplyView> = {}): AnnotationReplyView =>
  annotationReplyViewSchema.parse({
    id,
    annotationId: 'mark-4',
    authorKind: 'person',
    body,
    createdBy: 'u-anna',
    createdByName: 'Anna Weber',
    createdAt: '2026-10-29T09:00:00Z',
    mentions: [],
    editedAt: null,
    ...overrides,
  })

const annotation = (overrides: Partial<AnnotationView> = {}): AnnotationView => ({
  id: 'mark-4',
  documentId: 'doc-eg',
  number: 4,
  page: 2,
  shape: 'region',
  x: 0.25,
  y: 0.5,
  w: 0.125,
  h: 0.25,
  kind: 'defect',
  body: 'Tür im Flur ist zu schmal',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: 'u-me',
  assigneeName: 'Miriam Hofer',
  dueOn: null,
  revisionNumber: 3,
  onCurrentRevision: true,
  createdBy: 'u-anna',
  createdByName: 'Anna Weber',
  createdAt: '2026-10-29T08:00:00Z',
  updatedAt: '2026-10-29T08:00:00Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [reply('r1', 'Bitte bis Freitag klären.')],
  canEdit: true,
  canDelete: false,
  ...overrides,
})

const loading = (mark: AnnotationView = annotation()) => vi.fn(async () => mark)
const refusing = () => vi.fn(async (): Promise<AnnotationView> => Promise.reject(new Error('503')))

function open(item: InboxItemView, props: Partial<InboxOpenedProps> = {}) {
  const moves = { finish: vi.fn(), postpone: vi.fn(), bringBack: vi.fn() }
  const handlers = { moves, onAnswered: vi.fn(), onPick: vi.fn() }
  render(
    <I18nProvider initialLocale="de">
      <InboxOpened item={item} {...handlers} {...props} />
    </I18nProvider>
  )
  return handlers
}

test.each(['said_over', 'whether_over'])('one that may be over (%s) is not called a confirmation, nor asked for a date', (variant) => {
  open(entry({ type: 'decision.confirm_requested', resourceType: 'project', resourceId: 'p1', anchorId: 'p1', variant, subject: 'Wohnbau', excerpt: 'Estrich trocknet bis 20. Jänner', askedBy: 'u-anna', askedByName: 'Anna Weber', answerIn: null }))
  expect(screen.queryByText(/Bestätigung/)).not.toBeInTheDocument()
  expect(screen.getByTestId('inbox-opened-later')).toHaveTextContent(/^Später$/)
})

test('says once what a returned decision reads, and asks nobody to confirm it', () => {
  open(entry({ type: 'decision.confirm_requested', resourceType: 'project', resourceId: 'p1', anchorId: 'p1', variant: 'returned', subject: 'Wohnbau', excerpt: 'Zaun 1,50 m', answerIn: null }))
  expect(screen.getByTestId('inbox-opened-title')).toHaveTextContent('Anna Weber weiß nichts von einer Entscheidung')
  expect(screen.getAllByText('Zaun 1,50 m')).toHaveLength(1)
  expect(screen.queryByText(/Bestätigung/)).toBeNull()
})

describe('InboxOpened — an entry about a mark', () => {
  test('the reply box answers through the mark client, says so, shows the reply and hands the entry on', async () => {
    const sent = annotation({ replies: [reply('r1', 'Bitte bis Freitag klären.'), reply('r2', 'Ist bestellt.', { createdByName: 'Miriam Hofer' })] })
    const markClient: InboxMarkClient = { reply: vi.fn(async () => ({ annotation: sent, replyId: 'r2', wake: 'none' }) as never), update: vi.fn() }
    const item = entry()
    const { onAnswered } = open(item, { loadMark: loading(), markClient })
    await userEvent.type(await screen.findByLabelText('Ihre Antwort auf Anmerkung 4'), '  Ist bestellt.  ')
    await userEvent.click(screen.getByTestId('inbox-opened-reply-send'))
    await waitFor(() => expect(onAnswered).toHaveBeenCalledWith(item))
    expect(markClient.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', { body: 'Ist bestellt.' })
    expect(toast).toHaveBeenCalledWith('Antwort gesendet.', undefined)
    expect(screen.getByTestId('inbox-mark-thread')).toHaveTextContent('Ist bestellt.')
  })

  describe('what the sent reply says back', () => {
    const answered = (wake: string): InboxMarkClient => ({
      reply: vi.fn(async () => ({ annotation: annotation({ replies: [reply('r2', 'Ist bestellt.')] }), replyId: 'r2', wake }) as never),
      update: vi.fn(),
    })
    const answerWith = async (markClient: InboxMarkClient, words: string) => {
      server.use(
        http.get('/api/assignments/:type/:id/candidates', () =>
          HttpResponse.json({ candidates: [{ userId: 'u-jakob', name: 'Jakob Huber', email: null, profilePictureUrl: null }] })
        )
      )
      vi.mocked(toast).mockClear()
      open(entry(), { loadMark: loading(), markClient })
      const box = await screen.findByLabelText('Ihre Antwort auf Anmerkung 4')
      await userEvent.type(box, words)
      return box
    }

    test('how to reach the agent when nothing wakes it', async () => {
      await answerWith(answered('off'), 'Ist bestellt.{Enter}')
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining(`erst, wenn Sie es im Dokument mit @${PRODUCT_NAME} fragen`), undefined))
    })

    test('whom of the people it names the server did not tell', async () => {
      const markClient = answered('none')
      const box = await answerWith(markClient, '@Ja')
      await userEvent.click(await screen.findByTestId('mention-option'))
      await userEvent.type(box, 'bitte prüfen{Enter}')
      await waitFor(() =>
        expect(markClient.reply).toHaveBeenCalledWith('doc-eg', 'mark-4', {
          body: '@Jakob Huber bitte prüfen',
          mentions: [{ targetId: 'u-jakob', display: 'Jakob Huber' }],
        })
      )
      expect(toast).toHaveBeenCalledWith('Antwort gesendet.', { description: expect.stringContaining('Jakob Huber') })
    })

    test('nothing when it did not go, and the words stay in the box', async () => {
      const box = await answerWith({ reply: vi.fn(async () => Promise.reject(new Error('500'))), update: vi.fn() }, 'Ist bestellt.{Enter}')
      expect(await screen.findByText('Das hat nicht geklappt. Es hat sich nichts geändert. Bitte versuchen Sie es erneut.')).toBeInTheDocument()
      expect(box).toHaveValue('Ist bestellt.')
      expect(toast).not.toHaveBeenCalled()
    })
  })

  test('leads the agent’s question to the document when it must be answered from there, with the inbox as the way back', async () => {
    open(entry({ type: 'agent.asks_you', actorName: null, actorUserId: null, answerIn: 'review' }), { loadMark: loading() })
    await screen.findByTestId('inbox-mark-place')
    expect(screen.getByTestId('inbox-opened-go')).toHaveTextContent('Im Dokument beantworten')
    expect(screen.getByTestId('inbox-opened-go')).toHaveAttribute('href', `${HREF}&back=${encodeURIComponent('/app/inbox?item=i1')}`)
    expect(screen.queryByTestId('inbox-opened-reply')).not.toBeInTheDocument()
  })

  test('offers no reply box when the server says the reader may not answer the mark', async () => {
    open(entry({ answerIn: null }), { loadMark: loading() })
    await screen.findByTestId('inbox-mark-place')
    expect(screen.queryByTestId('inbox-opened-reply')).not.toBeInTheDocument()
  })

  test('offers no reply box once the mark is settled', async () => {
    open(entry(), { loadMark: loading(annotation({ status: 'resolved' })) })
    await screen.findByTestId('inbox-mark-place')
    expect(screen.queryByTestId('inbox-opened-reply')).not.toBeInTheDocument()
  })

  test('says what kind it is and what takes it off the list, and leads to the rule for that kind', async () => {
    open(entry({ category: 'requests' }), { loadMark: loading() })
    expect(screen.getByTestId('inbox-why')).toHaveTextContent('Anfragen an Sie. Bleibt hier, bis die Aufgabe erledigt ist.')
    expect(screen.getByTestId('inbox-why-rules')).toHaveAttribute('href', expect.stringContaining('rules=requests'))
    await screen.findByTestId('inbox-mark-place')
  })

  test('a mark on words of a text shows those words and leads to them, where a mark on a sheet shows its place', async () => {
    const passage = { exact: 'Die Tür im Flur ist 80 cm breit.', prefix: '', suffix: '' }
    const onWords = annotation({ page: 1, shape: 'point', w: null, h: null, passage })
    open(entry({ subject: 'Besprechung.md' }), { loadMark: loading(onWords) })

    const place = await screen.findByTestId('inbox-mark-place')
    expect(screen.getByTestId('inbox-mark-words')).toHaveTextContent('Die Tür im Flur ist 80 cm breit.')
    expect(place).toHaveAttribute('href', expect.stringContaining('/app/projects/p1/files'))
    expect(place).toHaveAccessibleName(/Die Tür im Flur ist 80 cm breit\..*Besprechung\.md/)
    expect(place).not.toHaveTextContent('Seite 1')
    expect(screen.queryByTestId('inbox-mark-crop')).not.toBeInTheDocument()
  })

  test('a mark on words of an earlier Fassung still shows them, and says where it stands', async () => {
    const passage = { exact: 'Raum 12, 14 m²', prefix: '', suffix: '' }
    const onWords = annotation({ page: 1, shape: 'point', w: null, h: null, passage, onCurrentRevision: false, revisionNumber: 2 })
    open(entry(), { loadMark: loading(onWords) })

    expect(await screen.findByTestId('inbox-mark-words')).toHaveTextContent('Raum 12, 14 m²')
    expect(screen.getByTestId('inbox-mark-elsewhere')).toHaveTextContent('Fassung 2')
  })

  test('a mark that fails to load says so, and the entry can still be finished and opened in the document', async () => {
    const item = entry()
    const { moves } = open(item, { loadMark: refusing() })
    expect(await screen.findByText('Die Anmerkung konnte nicht geladen werden. Öffnen Sie sie im Dokument.')).toBeInTheDocument()
    expect(screen.queryByTestId('inbox-opened-reply')).not.toBeInTheDocument()
    expect(screen.getByTestId('inbox-opened-go')).toHaveTextContent('Im Dokument öffnen')
    await userEvent.click(screen.getByTestId('inbox-opened-done'))
    expect(moves.finish).toHaveBeenCalledWith(item)
  })
})

describe('InboxOpened — an entry about an open point from a chat', () => {
  const LONG = `Der Fluchtweg im 2. OG ist 3 m zu lang. ${'Das Stiegenhaus rückt nach Norden. '.repeat(8)}Bitte mit der Brandschutzplanung klären.`
  const point = (overrides: Partial<InboxItemView> = {}) =>
    entry({ resourceType: 'project', resourceId: 'p1', anchorId: 'issue-1', subject: 'Wohnbau', related: null, variant: 'issue', excerpt: `${LONG.slice(0, 160)}…`, href: '/app/projects/p1/open-points?issue=issue-1', askedBy: 'u-anna', askedByName: 'Anna Weber', ...overrides })
  const client = (detail: { canChange?: boolean; status?: string } = {}): InboxIssueClient =>
    ({
      read: vi.fn(async () => ({
        issue: { id: 'issue-1', projectId: 'p1', body: LONG, status: detail.status ?? 'open' },
        canChange: detail.canChange ?? true,
        replies: [{ id: 'r1', body: 'Welche Tür?', createdBy: 'u-bert', createdByName: 'Bert', byAgent: false, createdAt: '2026-10-29T09:00:00Z' }],
      })),
      reply: vi.fn(async (_project: string, _issue: string, body: string) => ({ id: 'r2', body, createdBy: 'u-me', createdByName: 'Miriam Hofer', byAgent: false, createdAt: '2026-10-29T10:00:00Z' })),
      update: vi.fn(async () => ({})),
    }) as unknown as InboxIssueClient

  test('reads to its end and is answered here', async () => {
    const issueClient = client()
    const item = point()
    const { onAnswered } = open(item, { issueClient })
    await waitFor(() => expect(screen.getByTestId('inbox-opened-title')).toHaveTextContent('Bitte mit der Brandschutzplanung klären.'))
    expect(screen.getByTestId('inbox-mark-thread')).toHaveTextContent('Welche Tür?')
    await userEvent.type(screen.getByLabelText('Anna Weber antworten'), 'Die zum Hof.')
    await userEvent.click(screen.getByTestId('inbox-opened-reply-send'))
    await waitFor(() => expect(onAnswered).toHaveBeenCalledWith(item))
    expect(issueClient.reply).toHaveBeenCalledWith('p1', 'issue-1', 'Die zum Hof.')
    expect(screen.getByTestId('inbox-mark-thread')).toHaveTextContent('Die zum Hof.')
  })

  test('goes to a colleague who may settle it', async () => {
    server.use(
      http.get('/api/projects/p1/issues/assignees', () =>
        HttpResponse.json({ people: [{ userId: 'u-me', name: 'Miriam Hofer', email: null, you: true }, { userId: 'u-jakob', name: 'Jakob Huber', email: null, you: false }], nextCursor: null })
      )
    )
    const issueClient = client()
    const onPassedOn = vi.fn()
    open(point(), { issueClient, onPassedOn, viewerId: 'u-me' })
    await userEvent.click(await screen.findByTestId('inbox-pass-on'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Jakob Huber' }))
    await waitFor(() => expect(onPassedOn).toHaveBeenCalled())
    expect(issueClient.update).toHaveBeenCalledWith('p1', 'issue-1', { assigneeUserId: 'u-jakob' })
    expect(screen.queryByRole('menuitem', { name: 'Miriam Hofer' })).not.toBeInTheDocument()
  })

  test.each([
    ['who may only read the project', { canChange: false }],
    ['once it is closed', { status: 'resolved' }],
  ])('offers neither to one %s', async (_case, detail) => {
    open(point(), { issueClient: client(detail) })
    await screen.findByTestId('inbox-mark-thread')
    expect(screen.queryByTestId('inbox-opened-reply')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-pass-on')).not.toBeInTheDocument()
  })

  test('keeps the excerpt and the way to it when it cannot be loaded', async () => {
    const issueClient = { ...client(), read: vi.fn(async () => Promise.reject(new Error('503'))) } as unknown as InboxIssueClient
    open(point(), { issueClient })
    expect(await screen.findByText('Der Punkt konnte nicht geladen werden.')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-opened-title')).toHaveTextContent('Der Fluchtweg im 2. OG')
    expect(screen.getByTestId('inbox-opened-go')).toBeInTheDocument()
  })
})

describe('InboxOpened — a review asked for', () => {
  const review = (overrides: Partial<InboxItemView> = {}) =>
    entry({ type: 'document.review_requested', anchorId: 'ver-2', related: null, href: '/app/projects/p1/files?doc=doc-eg', answerIn: null, ...overrides })

  test('is decided right here while the round is open', async () => {
    server.use(http.get('/api/documents/:id/versions/:version', () => HttpResponse.json({}, { status: 503 })))
    open(review())
    expect(screen.getByTestId('inbox-review-actions')).toBeInTheDocument()
    await act(async () => {})
  })

  test.each([
    ['the round is settled', { state: 'resolved' }],
    ['the document is out of reach', { state: 'inert', href: null }],
    ['the entry names no version', { anchorId: null }],
    ['the entry names no document', { subject: null }],
  ] as const)('offers no decision once %s', (_case, change) => {
    open(review(change))
    expect(screen.queryByTestId('inbox-review-actions')).not.toBeInTheDocument()
  })
})

describe('InboxOpened — an entry about anything else', () => {
  test('one whose target the reader can no longer reach says so and leads nowhere', () => {
    open(entry({ type: 'mention.requested', resourceType: 'conversation', state: 'inert', href: null, subject: null, excerpt: null, projectName: null, anchorId: null, answerIn: null }))
    expect(screen.getByTestId('inbox-opened-body')).toHaveTextContent('Das ist für Sie nicht mehr verfügbar.')
    expect(screen.queryByTestId('inbox-opened-go')).not.toBeInTheDocument()
  })

  test('shows what the entry says, loads no mark and offers no reply box', () => {
    const loadMark = loading()
    const upload = entry({
      type: 'upload.completed',
      resourceType: 'upload_batch',
      resourceId: 'b1',
      anchorId: null,
      href: '/app/uploads/b1',
      subject: 'Wohnbau Nord',
      excerpt: null,
      actorName: null,
      actorUserId: null,
      actionable: false,
      answerIn: null,
    })
    open(upload, { loadMark })
    expect(screen.getByTestId('inbox-opened-title')).toHaveTextContent('Ihr Upload ist gelesen')
    expect(screen.getByTestId('inbox-opened-body')).toHaveTextContent('Wohnbau Nord: Öffnen Sie die Übersicht, um zu sehen, was angekommen ist.')
    expect(loadMark).not.toHaveBeenCalled()
    expect(screen.queryByTestId('inbox-mark-place')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-opened-reply')).not.toBeInTheDocument()
  })

  const chat = { type: 'mention.requested', resourceType: 'conversation', resourceId: 'c1', anchorId: null, href: '/app/chat/c1', answerIn: null } as const

  test('one the person put away says the request is still open, and offers to bring it back and nothing else', async () => {
    const item = entry({ ...chat, archived: true, state: 'archived' })
    const { moves } = open(item)
    expect(screen.getByTestId('inbox-outcome')).toHaveTextContent('Noch offen')
    expect(screen.queryByTestId('inbox-opened-done')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inbox-opened-later')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('inbox-opened-back'))
    expect(moves.bringBack).toHaveBeenCalledWith(item)
  })

  test('one that was settled where it came from says so and offers no move', () => {
    open(entry({ ...chat, state: 'resolved' }))
    expect(screen.getByTestId('inbox-outcome')).toHaveTextContent('Geklärt')
    for (const move of ['done', 'later', 'back']) expect(screen.queryByTestId(`inbox-opened-${move}`)).not.toBeInTheDocument()
  })
})
