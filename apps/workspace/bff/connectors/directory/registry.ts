import 'server-only'
import { setTimeout as pause } from 'node:timers/promises'
import { z } from 'zod'
import type { Outbound } from '../outbound'
import { changeOf, type RegistryChange } from './listing'

const SERVERS = 'https://registry.modelcontextprotocol.io/v0.1/servers'
export const CLIENT_NAME = 'connector-directory'
const PAGE_SIZE = 100
const ANSWERS_WITHIN_MS = 20_000
const PAUSES_MS = [1_000, 4_000]

const pageSchema = z.object({
  servers: z.array(z.unknown()),
  metadata: z.object({ nextCursor: z.string().nullish() }),
})

export interface RegistryPlace {
  readonly cursor: string | null
  /** Only servers changed since then, the withdrawn ones among them. Null reads every one there is. */
  readonly changedSince: Date | null
}

export interface RegistryPage {
  readonly changes: RegistryChange[]
  readonly nextCursor: string | null
}

export class RegistryRefused extends Error {
  constructor(readonly status: number) {
    super(`The registry answered ${status}`)
    this.name = 'RegistryRefused'
  }

  /** The request itself is wrong, so asking again gets the same answer. */
  get isFinal(): boolean {
    return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429
  }
}

function addressOf({ cursor, changedSince }: RegistryPlace): URL {
  const address = new URL(SERVERS)
  address.searchParams.set('version', 'latest')
  address.searchParams.set('limit', String(PAGE_SIZE))
  if (changedSince) address.searchParams.set('updated_since', changedSince.toISOString())
  if (cursor) address.searchParams.set('cursor', cursor)
  return address
}

async function readOnce(place: RegistryPlace, outbound: Outbound): Promise<RegistryPage> {
  const response = await outbound.fetch(addressOf(place), {
    headers: { accept: 'application/json', 'user-agent': CLIENT_NAME },
    signal: AbortSignal.timeout(ANSWERS_WITHIN_MS),
  })
  if (!response.ok) throw new RegistryRefused(response.status)
  const { servers, metadata } = pageSchema.parse(await response.json())
  const nextCursor = metadata.nextCursor || null
  if (nextCursor && nextCursor === place.cursor) throw new Error('The registry answered the same page again')
  return { changes: servers.map(changeOf).filter((change) => change !== null), nextCursor }
}

export async function readRegistryPage(place: RegistryPlace, outbound: Outbound): Promise<RegistryPage> {
  for (const wait of PAUSES_MS) {
    try {
      return await readOnce(place, outbound)
    } catch (error) {
      if (error instanceof RegistryRefused && error.isFinal) throw error
      await pause(wait)
    }
  }
  return readOnce(place, outbound)
}
