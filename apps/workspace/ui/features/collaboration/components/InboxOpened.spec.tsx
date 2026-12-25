import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { render, screen, waitFor } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { annotationReplyViewSchema, type AnnotationReplyView, type AnnotationView } from '@/lib/annotations/types'
import type { InboxItemView } from '@/lib/inbox/types'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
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
    <I18nProvider initialLocale="de" fixedLocale>
      <InboxOpened item={item} {...handlers} {...props} />
    </I18nProvider>
  )
  return handlers
}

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

describe('InboxOpened — an entry about anything else', () => {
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
