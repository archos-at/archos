import { isYourTurn, type ConversationActivity } from '@/lib/turns/conversation-activity'

interface Placed {
  id: string
  activity?: ConversationActivity | null
}

export function callingRows<T extends Placed & { current: boolean }>(rows: readonly T[]): T[] {
  return rows.filter((row) => isYourTurn(row.activity) && !row.current)
}

/** Those that need the person on top, then the newest. The limit cuts neither a chat that needs them nor the open one. */
export function railChatsOf<T extends Placed>(newestFirst: readonly T[], limit: number, isCurrent: (row: T) => boolean): T[] {
  const calling = newestFirst.filter((row) => isYourTurn(row.activity))
  const others = newestFirst.filter((row) => !isYourTurn(row.activity))
  const room = Math.max(0, limit - calling.length)
  const openIsFurtherDown = others.slice(room).some(isCurrent)
  const newest = openIsFurtherDown ? Math.max(0, room - 1) : room
  return [...calling, ...others.filter((row, index) => index < newest || isCurrent(row))]
}

export function keepPlaces<T extends Placed>(stood: readonly string[], now: readonly T[]): T[] {
  const byId = new Map(now.map((row) => [row.id, row]))
  const kept = stood.flatMap((id) => byId.get(id) ?? [])
  const known = new Set(stood)
  for (const [index, row] of now.entries()) if (!known.has(row.id)) kept.splice(index, 0, row)
  return kept
}
