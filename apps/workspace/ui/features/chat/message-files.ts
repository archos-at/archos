import type { ChatMessage } from './types'

export type MessageFile = NonNullable<ChatMessage['messageFiles']>[number]

export function filesArrivedWith(
  messages: readonly Pick<ChatMessage, 'id' | 'messageFiles'>[],
): Map<string, MessageFile[]> {
  const seen = new Set<string>()
  const arrived = new Map<string, MessageFile[]>()
  for (const { id, messageFiles } of messages) {
    const added = (messageFiles ?? []).filter((file) => !seen.has(file.fileName))
    for (const file of added) seen.add(file.fileName)
    if (added.length > 0) arrived.set(id, added)
  }
  return arrived
}
