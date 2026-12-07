/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { legacyHeaderName } from '@/lib/http/legacy-header-names'
import { ROOM_PEER_HEADER, roomPeerOf } from './peer-header'

const PEER = 'peer-abc12345'

const requestWith = (headers: Record<string, string>) => new Request('http://localhost/api/documents/d/annotations', { headers })

describe('the room peer header', () => {
  it('is still read under the name it had before', () => {
    expect(roomPeerOf(requestWith({ [legacyHeaderName(ROOM_PEER_HEADER)]: PEER }))).toBe(PEER)
  })

  it('prefers the new name when both arrive', () => {
    expect(roomPeerOf(requestWith({ 'x-room-peer': PEER, [legacyHeaderName(ROOM_PEER_HEADER)]: 'peer-other999' }))).toBe(PEER)
  })

  it('refuses a value that is not a peer id', () => {
    expect(roomPeerOf(requestWith({ 'x-room-peer': 'no' }))).toBeNull()
    expect(roomPeerOf(requestWith({}))).toBeNull()
  })

  it('refuses the agent’s peer id, so a person’s change is never announced as the agent’s', () => {
    expect(roomPeerOf(requestWith({ 'x-room-peer': 'agent-conv_42' }))).toBeNull()
  })
})
