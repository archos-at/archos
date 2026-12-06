import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { roomEventSchema, type RoomPeer } from '@/lib/annotations/room-types'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { RoomPeerState } from '../../hooks/use-document-room'
import { agentForShort, ReviewPageLayer } from './review-page-layer'
import { ReviewPanel } from './review-panel'
import { ballGroups, restingFocus } from '../../lib/review-balls'
import { ThreadCard } from './thread-card'
import { fixedStore } from '@/features/realtime/use-channel'
import { PRODUCT_NAME } from '@/lib/brand'
import { roundOf } from '../../hooks/review-round.fixtures'

const AGENT: RoomPeer = {
  peerId: 'agent-conv_42',
  userId: 'user_anna',
  name: PRODUCT_NAME,
  kind: 'piloti',
  forName: 'Anna Berger',
}

const agentState = (overrides: Partial<RoomPeerState> = {}): RoomPeerState => ({
  peer: AGENT,
  cursor: { page: 1, x: 0.4, y: 0.5 },
  movedAt: null,
  tool: 'select',
  viewport: null,
  draft: null,
  chat: null,
  label: null,
  selected: null,
  activity: null,
  highlight: null,
  expiresAt: Date.now() + 25_000,
  ...overrides,
})

function reviewWith(peers: RoomPeerState[]): DocumentReview {
  const room: Partial<DocumentReview['room']> = {
    peers: fixedStore(peers),
    highlights: fixedStore([]),
    sendCursor: () => {},
    sendDraft: () => {},
  }
  const agent: Partial<DocumentReview['piloti']> = { asks: [], openId: null, compose: () => 'ask_1', open: () => {} }
  const review: Partial<DocumentReview> = {
    annotations: [],
    tool: 'select',
    draft: null,
    selectedId: null,
    hoveredId: null,
    focus: null,
    room: room as DocumentReview['room'],
    piloti: agent as DocumentReview['piloti'],
    select: () => {},
    setDraft: () => {},
    hover: () => {},
    unread: new Set(),
    revisions: { isCurrent: true } as unknown as DocumentReview['revisions'],
    revisionChanges: { lensOn: false, changes: null } as unknown as DocumentReview['revisionChanges'],
  }
  return review as DocumentReview
}

const cursorTag = () => {
  const cursor = document.querySelector<HTMLElement>('[data-slot="live-cursor"]')
  if (!cursor) throw new Error('no cursor on the page')
  return cursor
}

const renderLayer = (peers: RoomPeerState[]) =>
  render(
    <div style={{ position: 'relative', width: 800, height: 600 }}>
      <div>
        <ReviewPageLayer page={1} review={reviewWith(peers)} focused={false} />
      </div>
    </div>
  )

let restore: () => void
beforeEach(() => {
  restore = installLayoutObservers({ frameWidth: 800 })
})
afterEach(() => restore())

describe('the agent’s cursor on the canvas', () => {
  it('reads the agent · for Anna when its pointer says nothing else', () => {
    renderLayer([agentState()])
    const tag = cursorTag()
    expect(within(tag).getByText(PRODUCT_NAME)).toBeInTheDocument()
    expect(within(tag).getByTestId('agent-cursor-for')).toHaveTextContent('· for Anna')
    expect(tag.textContent?.replace(/\s+/g, ' ')).toMatch(new RegExp(String.raw`^${PRODUCT_NAME} ?· for Anna$`))
  })

  it('keeps „for Anna" beside its pointer label and what it is doing, outside the part that truncates', () => {
    renderLayer([agentState({ label: 'Treppe' })])
    expect(within(cursorTag()).getByText(`${PRODUCT_NAME} · Treppe`)).toHaveClass('truncate')
    expect(within(cursorTag()).getByTestId('agent-cursor-for')).toHaveTextContent('· for Anna')
    expect(within(cursorTag()).getByTestId('agent-cursor-for')).not.toHaveClass('truncate')
  })

  it('says it while it works, too', () => {
    renderLayer([agentState({ activity: { state: 'reading', box: null, label: 'sieht sich Seite 2 an' } })])
    expect(within(cursorTag()).getByText(`${PRODUCT_NAME} · sieht sich Seite 2 an`)).toBeInTheDocument()
    expect(within(cursorTag()).getByTestId('agent-cursor-for')).toHaveTextContent('· for Anna')
  })

  it('says which page it reads when the room only knows the box it reads', () => {
    renderLayer([agentState({ activity: { state: 'reading', box: { page: 2, x: 0, y: 0, w: 1, h: 1 }, label: null } })])
    expect(within(cursorTag()).getByText(`${PRODUCT_NAME} · reading page 2`)).toBeInTheDocument()
  })

  it('names nobody when the server could not', () => {
    const { forName: _, ...nameless } = AGENT
    renderLayer([agentState({ peer: nameless })])
    expect(within(cursorTag()).getByText(PRODUCT_NAME)).toBeInTheDocument()
    expect(screen.queryByTestId('agent-cursor-for')).not.toBeInTheDocument()
  })

  it('carries the name the server stamped through the room’s own parse', () => {
    const event = roomEventSchema.parse({ kind: 'presence', peer: AGENT, state: 'here', ttlMs: 25_000 })
    expect(event).toMatchObject({ peer: { forName: 'Anna Berger' } })
  })
})

describe('agentForShort', () => {
  it('takes the first name, the local part of a bare address, or nothing', () => {
    expect(agentForShort({ forName: 'Anna Berger' })).toBe('Anna')
    expect(agentForShort({ forName: '  Ben  ' })).toBe('Ben')
    expect(agentForShort({ forName: 'c.weber@buero.at' })).toBe('c.weber')
    expect(agentForShort({ forName: '   ' })).toBeNull()
    expect(agentForShort({})).toBeNull()
  })
})

const mark = (overrides: Partial<AnnotationView> = {}): AnnotationView => ({
  id: 'ann_4',
  documentId: 'doc_1',
  number: 4,
  page: 1,
  shape: 'point',
  x: 0.25,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Tür ohne Feuerwiderstandsklasse',
  basis: null,
  authorKind: 'piloti',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 2,
  onCurrentRevision: true,
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
  acceptedBy: 'user_anna',
  acceptedByName: 'Anna Berger',
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: true,
  ...overrides,
})

const reply = (overrides: Partial<AnnotationView['replies'][number]> = {}): AnnotationView['replies'][number] => ({
  id: 'r_1',
  annotationId: 'ann_4',
  authorKind: 'piloti',
  body: '1,20 m im Schnitt B-B.',
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-01T09:00:00.000Z',
  addressesPiloti: false,
  ...overrides,
})

function reviewOf(annotations: AnnotationView[]): DocumentReview {
  const balls = ballGroups(annotations, { me: null, canDecide: false })
  const review: Partial<DocumentReview> = {
    ...(reviewWith([]) as DocumentReview),
    annotations,
    listed: annotations,
    balls,
    round: roundOf(),
    meeting: { lineOf: () => null, lastMinutes: null } as unknown as DocumentReview['meeting'],
    revisions: { isCurrent: true } as unknown as DocumentReview['revisions'],
    revisionChanges: { changes: null, state: 'none', lensOn: false } as unknown as DocumentReview['revisionChanges'],
    focus: restingFocus(balls),
    counts: { open: annotations.length, proposed: 0, closed: 0, forYou: 0 },
    load: 'ready',
    documentId: 'doc_1',
    agentWakes: false,
    piloti: { asks: [], dismiss: () => {}, available: false } as unknown as DocumentReview['piloti'],
    select: () => {},
    revision: null,
    carried: [],
    tape: { available: false } as unknown as DocumentReview['tape'],
  }
  return review as DocumentReview
}

const renderThread = (annotation: AnnotationView) =>
  render(<ThreadCard review={reviewOf([annotation])} annotation={annotation} placement="right" canPickAssignee={false} />)

describe('the agent’s marks name the person they were set for', () => {
  it('on the pin’s tooltip and for a screen reader', () => {
    const annotation = mark()
    render(
      <div style={{ position: 'relative', width: 800, height: 600 }}>
        <div>
          <ReviewPageLayer page={1} review={reviewOf([annotation])} focused={false} />
        </div>
      </div>
    )
    const pin = screen.getByTestId('review-pin')
    expect(pin).toHaveAttribute('title', `${PRODUCT_NAME} · for Anna Berger`)
    expect(pin.getAttribute('aria-label')).toContain(`${PRODUCT_NAME} · for Anna Berger`)
  })

  it('says it is a proposal on the pin, and a person’s mark has no such line', () => {
    const annotations = [
      mark({ status: 'proposed', acceptedBy: null, acceptedByName: null }),
      mark({ id: 'ann_5', number: 5, authorKind: 'person', createdBy: 'user_ben', createdByName: 'Ben Huber' }),
    ]
    render(
      <div style={{ position: 'relative', width: 800, height: 600 }}>
        <div>
          <ReviewPageLayer page={1} review={reviewOf(annotations)} focused={false} />
        </div>
      </div>
    )
    const [proposal, person] = screen.getAllByTestId('review-pin')
    expect(proposal).toHaveAttribute('title', `Proposal by ${PRODUCT_NAME} · for Anna Berger`)
    expect(person).not.toHaveAttribute('title')
  })

  it('steps back while a count is open on the sheet: faded, and no pin takes a tap', () => {
    render(
      <div style={{ position: 'relative', width: 800, height: 600 }}>
        <ReviewPageLayer page={1} review={reviewOf([mark()])} focused={false} dimmed />
      </div>
    )
    const layer = screen.getByTestId('review-layer-1')
    expect(layer).toHaveAttribute('data-dimmed', 'true')
    expect(layer).toHaveAttribute('inert')
    expect(layer).toHaveClass('opacity-0')
  })

  it('names nobody in the tooltip when the directory does not know them', () => {
    render(
      <div style={{ position: 'relative', width: 800, height: 600 }}>
        <div>
          <ReviewPageLayer page={1} review={reviewOf([mark({ createdByName: null })])} focused={false} />
        </div>
      </div>
    )
    expect(screen.getByTestId('review-pin')).toHaveAttribute('title', PRODUCT_NAME)
  })

  it('in the list row, as the one who took it over: its ink and its „from" are theirs', () => {
    render(<ReviewPanel review={reviewOf([mark()])} onOpen={() => {}} />)
    expect(screen.getByTestId('review-row-meta')).toHaveTextContent(/^Correction from Anna Berger/)
  })

  it('in the thread: the finding’s byline, and a proposal’s', () => {
    const { unmount } = renderThread(mark())
    expect(screen.getByTestId('thread-byline')).toHaveTextContent(`${PRODUCT_NAME} · for Anna Berger`)
    unmount()
    renderThread(mark({ status: 'proposed', acceptedBy: null, acceptedByName: null }))
    expect(screen.getByTestId('thread-byline')).toHaveTextContent(`Proposal by ${PRODUCT_NAME} · for Anna Berger`)
    expect(screen.getByText('Proposal')).toBeInTheDocument()
  })

  it('falls back to the plain agent name for a mark nobody can be named for', () => {
    renderThread(mark({ createdByName: null }))
    expect(screen.getByTestId('thread-byline').textContent).toBe(PRODUCT_NAME)
  })
})

describe('the agent’s replies in a thread', () => {
  it('name the person they were written for, and a person’s reply keeps their own name', () => {
    renderThread(
      mark({
        replies: [
          reply(),
          reply({ id: 'r_2', authorKind: 'person', createdBy: 'user_ben', createdByName: 'Ben Huber', body: 'Danke' }),
        ],
      })
    )
    const bylines = screen.getAllByTestId('thread-byline')
    expect(bylines.map((node) => node.textContent)).toEqual([`${PRODUCT_NAME} · for Anna Berger`, `${PRODUCT_NAME} · for Anna Berger`])
    expect(screen.getByText('Ben Huber')).toBeInTheDocument()
    expect(screen.queryByTestId('thread-woken')).toBeNull()
  })

  it('say what woke them, in a line of their own with the whole story as its tooltip', () => {
    renderThread(
      mark({
        replies: [
          reply({ id: 'r_1', wokenBy: 'thread_mention' }),
          reply({ id: 'r_2', wokenBy: 'thread_reply' }),
          reply({ id: 'r_3', wokenBy: 'assigned' }),
          reply({ id: 'r_4', wokenBy: null }),
        ],
      })
    )
    const lines = screen.getAllByTestId('thread-woken')
    expect(lines.map((node) => node.textContent)).toEqual([
      'Woken by a mention',
      'Woken by a reply',
      'Woken by the delegation',
    ])
    expect(lines[0]).toHaveAttribute('title', 'Woken by Anna Berger in annotation 4')
  })

  it('leave the name out of the tooltip when it is not known', () => {
    renderThread(mark({ replies: [reply({ createdByName: null, wokenBy: 'thread_mention' })] }))
    expect(screen.getByTestId('thread-woken')).toHaveAttribute('title', 'Woken in annotation 4')
  })
})
