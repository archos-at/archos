import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import type { RoomPeer } from '@/lib/annotations/room-types'
import { fixedStore } from '@/features/realtime/use-channel'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { RoomPeerState } from '../../../hooks/use-document-room'
import { Presence } from './presence'

const here = (peer: RoomPeer): RoomPeerState => ({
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
})

const reviewWith = (peers: RoomPeerState[]) => ({ room: { peers: fixedStore(peers) } }) as unknown as DocumentReview

const PEOPLE: RoomPeer[] = [
  { peerId: 'tab-anna', userId: 'user_anna', name: 'Anna Berger', kind: 'person' },
  { peerId: 'tab-jakob', userId: 'user_jakob', name: 'Jakob Huber', kind: 'person' },
  { peerId: 'tab-lena', userId: 'user_lena', name: 'Lena Gruber', kind: 'person' },
]

describe('the faces in the header of a narrow view', () => {
  it('fold to the first face and the count of the rest below 384 px, never to nothing', () => {
    render(<Presence review={reviewWith(PEOPLE.map(here))} compact />)
    const [first, ...rest] = Array.from(screen.getByTestId('review-presence').children)

    expect(first).not.toHaveClass('@max-sm:hidden')
    const folded = rest.filter((face) => face.getAttribute('data-testid') !== 'review-presence-more')
    expect(folded.map((face) => face.classList.contains('@max-sm:hidden'))).toEqual([true, true])
    const more = screen.getByTestId('review-presence-more')
    expect(more).toHaveTextContent('+2')
    expect(more).toHaveClass('hidden', '@max-sm:flex')
  })

  it('shows every face, with no count, where nothing asks it to fold', () => {
    render(<Presence review={reviewWith(PEOPLE.map(here))} />)
    expect(screen.queryByTestId('review-presence-more')).toBeNull()
    const faces = Array.from(screen.getByTestId('review-presence').querySelectorAll('*'))
    expect(faces.filter((face) => face.classList.contains('@max-sm:hidden'))).toEqual([])
  })

  it('has nothing to fold for one face', () => {
    render(<Presence review={reviewWith([here(PEOPLE[0])])} compact />)
    expect(screen.queryByTestId('review-presence-more')).toBeNull()
  })
})

describe('the faces in the header', () => {
  it('never show the reader, though the same reader has the document open in another tab', () => {
    const otherTab: RoomPeer = { peerId: 'tab-anna-2', userId: 'user_anna', name: 'Anna Berger', kind: 'person' }
    const review = {
      room: { peers: fixedStore([here(otherTab), here(PEOPLE[1])]), self: { userId: 'user_anna', name: 'Anna Berger', kind: 'person' } },
    } as unknown as DocumentReview
    render(<Presence review={review} compact />)

    const faces = Array.from(screen.getByTestId('review-presence').children)
    expect(faces).toHaveLength(1)
    expect(faces[0]).toHaveTextContent('JH')
  })

  it('show nothing when the only other session is the reader’s own', () => {
    const review = {
      room: {
        peers: fixedStore([here({ peerId: 'tab-anna-2', userId: 'user_anna', name: 'Anna Berger', kind: 'person' })]),
        self: { userId: 'user_anna', name: 'Anna Berger', kind: 'person' },
      },
    } as unknown as DocumentReview
    render(<Presence review={review} compact />)
    expect(screen.queryByTestId('review-presence')).toBeNull()
  })
})
