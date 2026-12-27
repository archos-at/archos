import type { RoomTransport } from '../../hooks/use-document-room'
import type { ReviewInbox } from '../mark-news'

/** A guest is not in the office's live room: they see others' work when they come back, or the page refetches. */
export const quietRoomTransport = (): RoomTransport => ({
  connect: ({ onOpen }) => {
    onOpen()
    return () => {}
  },
  post: () => {},
})

const NOTHING = { affected: 0, pending: 0 }

/** A guest has no inbox, so nothing on the sheet is unread and marking it read changes nothing. */
export const guestInbox: ReviewInbox = {
  markMarkRead: async () => NOTHING,
  markMarksSetRead: async () => NOTHING,
  unreadMarks: async () => [],
}
