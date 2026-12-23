import 'server-only'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { ApiError } from '@/lib/api/errors'
import { findIcon, type ConnectorIcon, type ServerIdentity } from '../icon'
import { openOutbound } from '../outbound'
import { saveDirectoryIcon, type EntryAtDomain } from './repository'

const LOOKUPS_AT_ONCE = 8
const MAX_WAITING = 64

const underway = new Map<string, Promise<ConnectorIcon | null>>()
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

/** Looks for a listed service's picture and keeps the answer. Whoever asks for the same one meanwhile gets that answer. */
export function lookUpIcon(entry: EntryAtDomain, server: ServerIdentity): Promise<ConnectorIcon | null> {
  const asked = `${entry.id} ${entry.domain}`
  const same = underway.get(asked)
  if (same) return same
  const found = inTurn(() => lookUp(entry, server)).finally(() => underway.delete(asked))
  underway.set(asked, found)
  return found
}
