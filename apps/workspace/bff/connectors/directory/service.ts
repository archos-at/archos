import 'server-only'
import { getDomain } from 'tldts'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { selectConnectorsAt } from '../repository'
import { requireConnectors } from '../feature'
import { directoryIconPath } from '../icon-path'
import { MAX_DIRECTORY_OFFSET, type ConnectorDirectory, type ConnectorDirectoryQuery } from '../wire'
import { lookUpIcon } from './icon-lookup'
import { selectBestKnown, selectDirectoryIcon, selectMatching, selectReading, type Page } from './repository'
import { wordQueriesOf } from './words'

const DEFAULT_LISTED = 24
const SEARCHED_FROM_CHARS = 2
const ICON_FRESH_MS = 30 * 24 * 60 * 60 * 1000

function select(query: string, page: Page) {
  if (query.length < SEARCHED_FROM_CHARS) return selectBestKnown(page)
  const words = wordQueriesOf(query)
  return words ? selectMatching({ label: query.toLowerCase(), domain: getDomain(query, { allowPrivateDomains: true }), words }, page) : []
}

/** The public services a person can connect to: the best known ones, or those a query fits, the closest first. */
export async function searchDirectory(session: AuthorizedSession, query: ConnectorDirectoryQuery): Promise<ConnectorDirectory> {
  requireConnectors(session)
  const { offset = 0, limit = DEFAULT_LISTED } = query
  const [found, reading] = await Promise.all([
    select(query.query?.trim() ?? '', { offset, limit: limit + 1 }),
    selectReading(),
  ])
  const listed = found.slice(0, limit)
  const own = await selectConnectorsAt(
    { organizationId: session.organizationId, userId: session.userId },
    listed.map(({ url }) => url),
  )
  return {
    entries: listed.map(({ iconVersion, ...entry }) => ({
      ...entry,
      icon: directoryIconPath(entry.id, iconVersion),
      connectorId: own.get(entry.url) ?? null,
    })),
    more: found.length > limit && offset + limit <= MAX_DIRECTORY_OFFSET,
    readAt: reading.passFinishedAt?.toISOString() ?? null,
  }
}

export async function getDirectoryIcon(session: AuthorizedSession, id: string): Promise<{ image: Uint8Array; type: string }> {
  requireConnectors(session)
  const known = await selectDirectoryIcon(id)
  if (!known) throw new NotFoundError('The directory has no such service')
  const { entry, server, lookedAt, picture } = known
  const fresh = lookedAt !== null && Date.now() - lookedAt.getTime() < ICON_FRESH_MS
  const icon = fresh ? picture : ((await lookUpIcon(entry, server)) ?? picture)
  if (!icon) throw new NotFoundError('This service has no icon')
  return { image: Buffer.from(icon.image), type: icon.type }
}
