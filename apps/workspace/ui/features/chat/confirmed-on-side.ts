import { wasMintedHere, wasOnServerBefore } from './conversation-on-server'
import { isOnlyInThisBrowser } from './lib/unsaved-chats'

/** The chats this browser holds that still exist: a list kept here may name one deleted elsewhere. */
export function confirmedOnSide<T extends { id: string; createdAt: Date; untouched: boolean }>(
  rows: readonly T[],
  listing: { ids: readonly string[]; since: number } | undefined,
  isOpen: (row: T) => boolean
): T[] {
  const confirmed = new Set(listing?.ids ?? [])
  return rows.filter(
    (row) =>
      !row.untouched &&
      (isOpen(row) ||
        (wasMintedHere(row.id) && !(listing && wasOnServerBefore(row.id, listing.since))) ||
        isOnlyInThisBrowser(row.id) ||
        confirmed.has(row.id) ||
        (listing !== undefined && +new Date(row.createdAt) >= listing.since))
  )
}
