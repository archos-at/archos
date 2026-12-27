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

const PEOPLE: RoomPeer[] = [
  { peerId: 'tab-anna', userId: 'user_anna', name: 'Anna Berger', kind: 'person' },
  { peerId: 'tab-jakob', userId: 'user_jakob', name: 'Jakob Huber', kind: 'person' },
  { peerId: 'tab-lena', userId: 'user_lena', name: 'Lena Gruber', kind: 'person' },
]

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
})
