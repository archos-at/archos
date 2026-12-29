import type { FileServerView } from '@/lib/file-server/wire'

export type KnownServers = ReadonlyMap<string, string>

export const knownServers = (servers: readonly FileServerView[]): KnownServers => new Map(servers.map(({ id, connectedAt }) => [id, connectedAt]))

/** The server that took a code since: a new one, or a known one that was connected again. */
export const newlyConnected = (servers: readonly FileServerView[], known: KnownServers): FileServerView | null =>
  servers.find(({ id, connectedAt }) => known.get(id) !== connectedAt) ?? null
