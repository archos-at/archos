import 'server-only'
import { publishToUser } from '@/lib/events/bus'

export async function nudgeInbox(recipients: readonly string[]): Promise<number> {
  await Promise.all([...new Set(recipients)].map((userId) => publishToUser(userId, { kind: 'inbox.changed', pending: -1 })))
  return recipients.length
}
