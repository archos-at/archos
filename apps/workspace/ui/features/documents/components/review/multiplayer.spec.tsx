import { useState, type ComponentProps } from 'react'
import { act, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import type { RoomPeer } from '@/lib/annotations/room-types'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { RoomPeerState } from '../../hooks/use-document-room'
import { IDLE_TAPE } from '../../hooks/use-sheet-tape'
import { CURSOR_CHAT_LINGER_MS, CursorChat } from './cursor-chat'
import { walkPosition } from '../../lib/proposal-walk'
import { peerSide } from '../../lib/review-peers'
import { peerSelections } from '../../lib/review-peer-state'
import { ReviewPageLayer } from './review-page-layer'
import { ReviewStageContext } from './review-stage'
import { ballGroups } from '../../lib/review-balls'
import { fixedStore } from '@/features/realtime/use-channel'

const ANNA: RoomPeer = { peerId: 'tab-anna', userId: 'user_anna', name: 'Anna Berger', kind: 'person' }
const JAKOB: RoomPeer = { peerId: 'tab-jakob', userId: 'user_jakob', name: 'Jakob Huber', kind: 'person' }

const person = (peer: RoomPeer, overrides: Partial<RoomPeerState> = {}): RoomPeerState => ({
  peer,
  cursor: { page: 1, x: 0.4, y: 0.5 },
  movedAt: Date.now(),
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

const MARK = {
  id: 'ann_1',
  documentId: 'doc_1',
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.3,
  y: 0.3,
  w: null,
  h: null,
  status: 'open',
  authorKind: 'person',
  createdBy: 'user_me',
  onCurrentRevision: true,
  kind: 'defect',
} as AnnotationView

function reviewWith(peers: RoomPeerState[], annotations: AnnotationView[] = []): DocumentReview {
  const room: Partial<DocumentReview['room']> = {
    peers: fixedStore(peers),
    highlights: fixedStore([]),
    self: { peerId: 'tab-me', userId: 'user_me', name: 'Miriam Hofer', kind: 'person' } as DocumentReview['room']['self'],
    sendCursor: () => {},
    sendDraft: () => {},
  }
  const agent: Partial<DocumentReview['agent']> = { asks: [], openId: null, compose: () => 'ask_1', open: () => {} }
  const review: Partial<DocumentReview> = {
    annotations,
    tool: 'select',
    draft: null,
    selectedId: null,
    hoveredId: null,
    focus: null,
    room: room as DocumentReview['room'],
    agent: agent as DocumentReview['agent'],
    select: () => {},
    setDraft: () => {},
    hover: () => {},
    unread: new Set(),
    tape: IDLE_TAPE,
    revisions: { isCurrent: true } as unknown as DocumentReview['revisions'],
    revisionChanges: { lensOn: false, changes: null } as unknown as DocumentReview['revisionChanges'],
  }
  return review as DocumentReview
}

const renderLayerWith = (review: DocumentReview, props: Partial<ComponentProps<typeof ReviewPageLayer>> = {}) =>
  render(
    <div style={{ position: 'relative', width: 800, height: 600 }}>
      <div>
        <ReviewPageLayer page={1} review={review} focused {...props} />
      </div>
    </div>
  )

const renderLayer = (peers: RoomPeerState[], annotations: AnnotationView[] = [], focused = true) =>
  render(
    <div style={{ position: 'relative', width: 800, height: 600 }}>
      <div>
        <ReviewPageLayer page={1} review={reviewWith(peers, annotations)} focused={focused} />
      </div>
    </div>
  )

let restore: () => void
beforeEach(() => {
  restore = installLayoutObservers({ frameWidth: 800 })
})
afterEach(() => {
  restore()
  vi.useRealTimers()
})

describe('a colleague’s pointer', () => {
  it('says whose box is being dragged out', () => {
    renderLayer([person(ANNA, { draft: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } })])
    expect(within(screen.getByTestId('review-peer-draft')).getByText('Anna')).toBeInTheDocument()
  })

  it('is the arrow alone in the preview: no name, no words, no tag on a box or a mark over the drawing', () => {
    renderLayer(
      [
        person(ANNA, { chat: 'Hier fehlt die Kote', selected: 'ann_1' }),
        person(JAKOB, { draft: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }),
      ],
      [MARK],
      false
    )
    expect(document.querySelectorAll('[data-slot="live-cursor"]')).toHaveLength(2)
    expect(screen.queryByText('Anna Berger')).toBeNull()
    expect(screen.queryByText('Hier fehlt die Kote')).toBeNull()
    expect(within(screen.getByTestId('review-peer-draft')).queryByText('Jakob')).toBeNull()
    expect(screen.getByTestId('review-peer-selection')).toBeInTheDocument()
    expect(screen.queryByTestId('review-peer-selection-tag')).toBeNull()
  })
})

describe('the marks the others have open', () => {
  it('rings the mark in their colour and names them, one face per person, never the reader’s own tabs', () => {
    renderLayer(
      [
        person(ANNA, { selected: 'ann_1' }),
        person({ ...ANNA, peerId: 'tab-anna-2' }, { selected: 'ann_1' }),
        person(JAKOB, { selected: 'ann_1' }),
        person({ peerId: 'tab-me-2', userId: 'user_me', name: 'Miriam Hofer', kind: 'person' }, { selected: 'ann_1' }),
      ],
      [MARK]
    )
    expect(screen.getByTestId('review-peer-selection')).toBeInTheDocument()
    expect(screen.getByTestId('review-peer-selection-tag')).toHaveTextContent('Anna +1')
  })

  it('groups by mark and leaves the agent out: it says what it does with its own pointer', () => {
    const agent: RoomPeer = { peerId: 'agent-c', userId: 'user_anna', name: 'Agent', kind: 'piloti' }
    const selections = peerSelections(
      [person(ANNA, { selected: 'ann_1' }), person(JAKOB, { selected: 'ann_2' }), person(agent, { selected: 'ann_1' })],
      'user_me'
    )
    expect([...selections.entries()].map(([mark, states]) => [mark, states.map((state) => state.peer.userId)])).toEqual([
      ['ann_1', ['user_anna']],
      ['ann_2', ['user_jakob']],
    ])
  })
})

describe('who is out of view', () => {
  it('says where a colleague is from where their point is laid out, not from page numbers', () => {
    const view = { top: 100, bottom: 800 }
    expect(peerSide({ page: 2, y: 0.1 }, 1, { top: 700, height: 1000 }, view)).toBe('here')
    expect(peerSide({ page: 2, y: 0.5 }, 1, { top: 700, height: 1000 }, view)).toBe('below')
    expect(peerSide({ page: 1, y: 0.05 }, 1, { top: -400, height: 1000 }, view)).toBe('above')
  })

  it('falls back to the page numbers for a page that is not laid out', () => {
    expect(peerSide({ page: 3, y: 0.5 }, 1, null, null)).toBe('below')
    expect(peerSide({ page: 1, y: 0.5 }, 2, null, null)).toBe('above')
    expect(peerSide({ page: 2, y: 0.5 }, 2, null, null)).toBe('here')
  })
})

describe('the list counts', () => {
  const marks = [
    { status: 'open', shape: 'point', assigneeUserId: null, createdBy: 'user_me' },
    { status: 'proposed', shape: 'point', assigneeUserId: null, createdBy: 'user_anna' },
    { status: 'open', shape: 'region', assigneeUserId: 'user_me', createdBy: 'user_anna' },
    { status: 'resolved', shape: 'point', assigneeUserId: null, createdBy: 'user_anna' },
    { status: 'resolved', shape: 'point', assigneeUserId: 'user_me', createdBy: 'user_anna' },
    { status: 'proposed', shape: 'point', assigneeUserId: 'user_me', createdBy: 'user_me' },
    { status: 'open', shape: 'line', assigneeUserId: 'user_me', createdBy: 'user_me' },
    { status: 'open', shape: 'polygon', assigneeUserId: null, createdBy: 'user_me' },
  ] as const

  const reader = { me: 'user_me', canDecide: true }
  const grouped = (list: readonly (typeof marks)[number][]) => ballGroups(list as unknown as AnnotationView[], reader)

  it('counts under each group what the list shows there, so a title never promises more than its rows', () => {
    const { groups, closed } = grouped(marks)
    expect(groups.map((group) => [group.key, group.marks.length])).toEqual([
      ['you', 3],
      ['unassigned', 1],
    ])
    expect(closed?.marks).toHaveLength(2)
  })

  it('leaves a kept measurement out of every group: it is a fact on the sheet, not a to-do', () => {
    const measured = marks.filter((mark) => mark.shape === 'line' || mark.shape === 'polygon')
    expect(grouped(measured)).toMatchObject({ groups: [], closed: null })
  })
})

describe('walking the proposals', () => {
  it("says where a proposal stands among those on this Fassung, and nothing for anything else", () => {
    const marks = [
      { id: 'a', status: 'open', onCurrentRevision: true },
      { id: 'p1', status: 'proposed', onCurrentRevision: true },
      { id: 'old', status: 'proposed', onCurrentRevision: false },
      { id: 'p2', status: 'proposed', onCurrentRevision: true },
    ] as const
    expect(walkPosition(marks, 'p2')).toEqual({ index: 2, total: 2 })
    expect(walkPosition(marks, 'a')).toBeNull()
  })
})

describe('cursor chat', () => {
  it('types live into the room, and Enter lets the line linger before it clears', () => {
    vi.useFakeTimers()
    const said: Array<string | null> = []
    const onClose = vi.fn()
    render(<CursorChat userId="user_me" from={{ x: 100, y: 100 }} onChat={(text) => said.push(text)} onClose={onClose} />)
    const field = screen.getByTestId('cursor-chat-input')

    fireEvent.change(field, { target: { value: 'H' } })
    fireEvent.change(field, { target: { value: 'Hier' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(said).toEqual(['H', 'Hier'])
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => void vi.advanceTimersByTime(CURSOR_CHAT_LINGER_MS))
    expect(said).toEqual(['H', 'Hier', null])
  })

  it('takes the line away at once on Esc, and keeps Esc from closing anything else', () => {
    const said: Array<string | null> = []
    const outside = vi.fn()
    window.addEventListener('keydown', outside)
    try {
      render(<CursorChat userId="user_me" from={null} onChat={(text) => said.push(text)} onClose={() => {}} />)
      const field = screen.getByTestId('cursor-chat-input')
      fireEvent.change(field, { target: { value: 'Hier' } })
      fireEvent.keyDown(field, { key: 'Escape' })
      expect(said).toEqual(['Hier', null])
      expect(outside).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', outside)
    }
  })
})

describe('the cursor chat and the reader on the keyboard', () => {
  function WithChat() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          say
        </button>
        {open && <CursorChat userId="user_me" from={null} onChat={() => {}} onClose={() => setOpen(false)} />}
      </>
    )
  }

  it('gives the focus back to what had it once the bubble goes', async () => {
    render(<WithChat />)
    const trigger = screen.getByRole('button', { name: 'say' })
    trigger.focus()
    fireEvent.click(trigger)
    const field = screen.getByTestId('cursor-chat-input')
    expect(field).toHaveFocus()

    fireEvent.keyDown(field, { key: 'Escape' })
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    expect(screen.queryByTestId('cursor-chat')).toBeNull()
    expect(trigger).toHaveFocus()
  })
})

describe('the pins of an older revision', () => {
  const older = (focus: DocumentReview['focus'], listed: AnnotationView[]) => ({
    ...reviewWith([], [MARK, { ...MARK, id: 'ann_2', number: 2, status: 'resolved' } as AnnotationView]),
    revisions: { isCurrent: false } as unknown as DocumentReview['revisions'],
    focus,
    listed,
  })

  it('draws every item as it stood, the closed ones with their check, and no group of the current list fades one', () => {
    render(
      <div style={{ position: 'relative', width: 800, height: 600 }}>
        <div>
          <ReviewPageLayer page={1} review={older('person:user_jakob', [])} focused />
        </div>
      </div>
    )
    const pins = screen.getAllByTestId('review-pin')
    expect(pins.map((pin) => pin.getAttribute('aria-label'))).toEqual([expect.stringMatching(/^Annotation 1/), expect.stringMatching(/^Annotation 2/)])
    for (const pin of pins) expect(pin).not.toHaveAttribute('data-outside')
  })
})

describe('the changes lens on the sheet', () => {
  const marks = [
    { ...MARK, id: 'ann_touched', number: 1, x: 0.2 },
    { ...MARK, id: 'ann_mine', number: 2, x: 0.5, assigneeUserId: 'user_me', createdBy: 'user_anna' },
    { ...MARK, id: 'ann_other', number: 3, x: 0.8, assigneeUserId: 'user_jakob' },
  ] as AnnotationView[]
  const lens = (focus: DocumentReview['focus'], listed: AnnotationView[] = []) => ({
    ...reviewWith([], marks),
    canAnnotate: true,
    focus,
    listed,
    revisionChanges: {
      lensOn: true,
      changes: { answers: [{ annotationId: 'ann_touched', state: 'changed_here', placed: null }], revision: { number: 4 } },
    } as unknown as DocumentReview['revisionChanges'],
  })
  const outside = () => screen.getAllByTestId('review-pin').filter((pin) => pin.hasAttribute('data-outside')).map((pin) => pin.getAttribute('aria-label')?.match(/^\S+ \d+/)?.[0])

  it('keeps what the revision touched and what waits on you, and folds the rest to a dot', () => {
    renderLayerWith(lens('you'))
    expect(outside()).toEqual(['Annotation 3'])
  })

  it('gives way to a colleague’s group the list has open', () => {
    renderLayerWith(lens('person:user_jakob', [marks[2] as AnnotationView]))
    expect(outside()).toEqual(['Annotation 1', 'Annotation 2'])
  })

  describe('in the one view, which has no lens', () => {
    const pin = (number: number): HTMLElement =>
      screen.getAllByTestId('review-pin').find((one) => one.getAttribute('aria-label')?.startsWith(`Annotation ${number}`)) as HTMLElement
    const quiet = () =>
      screen
        .getAllByTestId('review-pin')
        .filter((one) => one.closest('[data-annotation-id]')?.hasAttribute('data-quiet'))
        .map((one) => one.getAttribute('aria-label')?.match(/^\S+ \d+/)?.[0])

    it('keeps every pin whole where the old review’s lens folds the untouched ones to a dot', () => {
      renderLayerWith(lens(null), { lens: false })
      expect(outside()).toEqual([])
    })

    it('still folds to dots outside the group the Details list has open', () => {
      renderLayerWith(lens('person:user_jakob', [marks[2] as AnnotationView]), { lens: false })
      expect(outside()).toEqual(['Annotation 1', 'Annotation 2'])
    })

    it('steps every pin but the open one back to 40 % while something else holds the plan', () => {
      renderLayerWith({ ...lens(null), selectedId: 'ann_mine' }, { lens: false, quiet: true })
      expect(quiet()).toEqual(['Annotation 1', 'Annotation 3'])
      expect(pin(1).closest('[data-annotation-id]')).toHaveClass('opacity-40')
      expect(pin(2).closest('[data-annotation-id]')).not.toHaveClass('opacity-40')
    })

    it('stands off its point on a short leader, its tip turned to it, a dot in the pin’s ink on the point, where the layout moves it', () => {
      const tags = new Map([
        ['ann_touched', { slot: 6, dx: 12, dy: 19, end: { x: 24, y: 7 } }],
        ['ann_mine', { slot: 0, dx: 0, dy: 0, end: null }],
      ])
      renderLayerWith(lens(null), { lens: false, tags })
      expect(pin(1)).toHaveAttribute('data-led')
      expect(pin(1)).toHaveClass('rounded-tl-none')
      expect(pin(2)).not.toHaveAttribute('data-led')
      expect(pin(3)).not.toHaveAttribute('data-led')
      expect(screen.getAllByTestId('plan-tag-leader')).toHaveLength(1)
      expect(screen.getByTestId('plan-tag-dot').style.backgroundColor).toBe(pin(1).style.borderColor)
      expect(screen.getByTestId('plan-tag-leader').style.width).toBe('25px')
    })
  })
})

describe('a note card on the sheet', () => {
  const opened = (rail: number | undefined) => {
    const review = { ...reviewWith([], [{ ...MARK, id: 'ann_card' }]), selectedId: 'ann_card', listed: [] }
    render(
      <ReviewStageContext.Provider value={() => ({ top: 0, bottom: 600, right: rail })}>
        <ReviewPageLayer page={1} review={review} focused renderThread={(anchor) => <p data-testid="card">{anchor.placement}</p>} />
      </ReviewStageContext.Provider>
    )
    return screen.getByTestId('card').textContent
  }

  it('opens away from the tool rail when its own side would reach under it', () => {
    expect(opened(640)).toBe('below')
  })

  it('keeps the side it has the room for where no rail stands', () => {
    expect(opened(undefined)).toBe('right')
  })
})
