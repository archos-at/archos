import 'server-only'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import { findIcon, type ConnectorIcon, type ServerIdentity } from '../icon'
import { openOutbound } from '../outbound'
import { saveDirectoryIcon, selectDirectoryIcon, type EntryAtDomain } from './repository'

const ICON_FRESH_MS = 30 * 24 * 60 * 60 * 1000
const LOOKUPS_AT_ONCE = 8
const MAX_WAITING = 64

type Picture = Pick<ConnectorIcon, 'image' | 'type'>

const underway = new Map<string, Promise<Picture | null>>()
const waiting: Array<() => void> = []
let running = 0

class TooManyLookups extends ApiError {
  constructor() {
    super(503, 'ICON_LOOKUP_BUSY', 'Too many pictures are being looked for. Ask again shortly.')
  }
}

async function inTurn<T>(run: () => Promise<T>): Promise<T> {
  if (running >= LOOKUPS_AT_ONCE) {
    if (waiting.length >= MAX_WAITING) throw new TooManyLookups()
    await new Promise<void>((go) => waiting.push(go))
  } else {
    running += 1
  }
  try {
    return await run()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running -= 1
  }
}

async function keep(entry: EntryAtDomain, icon: ConnectorIcon | null): Promise<void> {
  try {
    await withPlatformAccess('connector directory: the public picture of a listed service, for every office', () => saveDirectoryIcon(entry, icon))
  } catch (error) {
    console.warn(`[connectors] no directory picture kept for ${entry.domain}: ${error instanceof Error ? error.name : 'unknown'}`)
  }
}

async function lookUp(entry: EntryAtDomain, server: ServerIdentity): Promise<ConnectorIcon | null> {
  const outbound = openOutbound()
  try {
    const icon = await findIcon(entry.url, server, outbound)
    await keep(entry, icon)
    return icon
  } finally {
    await outbound.close()
  }
}

async function readOrLookUp(id: string): Promise<Picture | null> {
  const known = await selectDirectoryIcon(id)
  if (!known) throw new NotFoundError('The directory has no such service')
  const { entry, server, lookedAt, picture } = known
  if (lookedAt !== null && Date.now() - lookedAt.getTime() < ICON_FRESH_MS) return picture
  return (await inTurn(() => lookUp(entry, server))) ?? picture
}

/** A listed service's picture, looked for when nobody has yet. Whoever asks for the same one meanwhile gets that answer. */
export function directoryIcon(id: string): Promise<Picture | null> {
  const same = underway.get(id)
  if (same) return same
  const found = readOrLookUp(id).finally(() => underway.delete(id))
  underway.set(id, found)
  return found
}
