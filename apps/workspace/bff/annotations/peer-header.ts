import { clientPeerIdSchema } from '@/lib/realtime/types'

export const ROOM_PEER_HEADER = 'x-room-peer'

export function roomPeerOf(request: Request): string | null {
  const value = request.headers.get(ROOM_PEER_HEADER)
  return value && clientPeerIdSchema.safeParse(value).success ? value : null
}
