import type { InboxClient } from '@/lib/inbox/client'
import type { RoomTransport } from '../../hooks/use-document-room'

/** A guest is not in the office's live room: they see others' work when they come back, or the page refetches. */
export const quietRoomTransport = (): RoomTransport => ({
  connect: ({ onOpen }) => {
    onOpen()
    return () => {}
  },
  post: () => {},
})

const NOTHING = { affected: 0, pending: 0 }
const NO_INBOX = (): Promise<never> => Promise.reject(new Error('A guest has no inbox.'))

/** A guest has no inbox, so nothing on the sheet is unread and marking it read changes nothing. */
export const guestInbox: InboxClient = {
  list: NO_INBOX,
  summary: NO_INBOX,
  markRead: async () => NOTHING,
  markAllRead: async () => NOTHING,
  markNewsRead: async () => NOTHING,
  markMarkRead: async () => NOTHING,
  markMarksSetRead: async () => NOTHING,
  markRevisionRead: async () => NOTHING,
  unreadMarks: async () => [],
  markUnread: async () => NOTHING,
  archive: async () => NOTHING,
  unarchive: async () => NOTHING,
  snooze: async () => NOTHING,
  unsnooze: async () => NOTHING,
  archiveAll: NO_INBOX,
  archiveNews: NO_INBOX,
  archiveMany: NO_INBOX,
  waitingOn: NO_INBOX,
  remind: NO_INBOX,
  unarchiveAll: async () => NOTHING,
}
