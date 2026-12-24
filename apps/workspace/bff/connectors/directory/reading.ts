import 'server-only'
import { openOutbound } from '../outbound'
import { LISTING_RULES_VERSION } from './listing'
import { MAX_RANKING_BYTES, readRanking } from './ranking'
import { readRegistryPage, RegistryRefused } from './registry'
import { saveReading, selectDomains, selectReading, storeChanges, storeRanking, type ReadingState } from './repository'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const READS_FOR_MS = 8 * MINUTE
const RANKING_WITHIN_MS = 3 * MINUTE
const CHANGES_OVERLAP_MS = 10 * MINUTE
const RANKING_FRESH_MS = 7 * DAY
const BEFORE_ANY_SERVER_WAS_LISTED = new Date('2020-01-01T00:00:00Z')
/** Its publisher allows one download a day, a failed one counts. */
const RANKING_TRIED_EVERY_MS = DAY

export interface DirectoryReading {
  pages: number
  listed: number
  dropped: number
  refused: number
  passFinished: boolean
  /** How many domains of the directory the ranking holds; null where it was not due. */
  ranked: number | null
}

const olderThan = (moment: Date | null, age: number): boolean => moment === null || Date.now() - moment.getTime() >= age

async function placeReached(): Promise<ReadingState> {
  const reached = await selectReading()
  if (reached.listingRules === LISTING_RULES_VERSION) return reached
  const holdsOlderListings = reached.cursor !== null || reached.changesReadUntil !== null
  const fromTheStart = {
    cursor: null,
    passStartedAt: null,
    changesReadUntil: holdsOlderListings ? BEFORE_ANY_SERVER_WAS_LISTED : null,
    listingRules: LISTING_RULES_VERSION,
  }
  await saveReading(fromTheStart)
  return { ...reached, ...fromTheStart }
}

async function readRegistry(stopAt: number, counts: DirectoryReading): Promise<void> {
  const reached = await placeReached()
  const passStartedAt = reached.passStartedAt ?? new Date()
  const changedSince = reached.changesReadUntil && new Date(reached.changesReadUntil.getTime() - CHANGES_OVERLAP_MS)
  let { cursor } = reached
  const outbound = openOutbound()
  try {
    do {
      const page = await readRegistryPage({ cursor, changedSince }, outbound)
      const refused = await storeChanges(page.changes)
      if (refused.length > 0) console.warn(`[connectors] the directory could not store ${refused.join(', ')}`)
      cursor = page.nextCursor
      await saveReading(
        cursor
          ? { cursor, passStartedAt }
          : { cursor: null, passStartedAt: null, passFinishedAt: new Date(), changesReadUntil: passStartedAt },
      )
      const listed = page.changes.filter(({ listing }) => listing !== null).length
      counts.pages += 1
      counts.listed += listed - refused.length
      counts.dropped += page.changes.length - listed
      counts.refused += refused.length
      counts.passFinished = cursor === null
    } while (cursor && Date.now() < stopAt)
  } catch (error) {
    if (cursor && error instanceof RegistryRefused && error.isFinal) await saveReading({ cursor: null, passStartedAt: null })
    throw error
  } finally {
    await outbound.close()
  }
}

const rankingIsDue = ({ passFinishedAt, rankingReadAt, rankingTriedAt }: ReadingState): boolean =>
  passFinishedAt !== null && olderThan(rankingReadAt, RANKING_FRESH_MS) && olderThan(rankingTriedAt, RANKING_TRIED_EVERY_MS)

async function rankDirectory(counts: DirectoryReading): Promise<void> {
  if (!rankingIsDue(await selectReading())) return
  await saveReading({ rankingTriedAt: new Date() })
  const outbound = openOutbound({ maxAnswerBytes: MAX_RANKING_BYTES })
  try {
    const ranks = await readRanking(await selectDomains(), outbound, AbortSignal.timeout(RANKING_WITHIN_MS))
    if (ranks.size === 0) throw new Error('The ranking holds no domain of the directory')
    await storeRanking(ranks)
    await saveReading({ rankingReadAt: new Date() })
    counts.ranked = ranks.size
  } finally {
    await outbound.close()
  }
}

/** Reads for as long as one run may take, and the next run goes on from there. A source that fails leaves our copy as it is. */
export async function readDirectorySources({ readFor = READS_FOR_MS }: { readFor?: number } = {}): Promise<DirectoryReading> {
  const stopAt = Date.now() + readFor
  const counts: DirectoryReading = { pages: 0, listed: 0, dropped: 0, refused: 0, passFinished: false, ranked: null }
  const [registry] = await Promise.allSettled([readRegistry(stopAt, counts)])
  if (Date.now() + RANKING_WITHIN_MS <= stopAt) await rankDirectory(counts)
  if (registry.status === 'rejected') throw registry.reason
  return counts
}
