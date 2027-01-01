import { setTimeout as pause } from 'node:timers/promises'
import { isShare, readConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { trustedDataFolder } from '../install/index.ts'
import { readStatus } from '../link/status.ts'
import { explain } from './shell.ts'

const PATIENCE_MS = 12_000
const LOOK_MS = 500

/** Whoever installs the program may open a share that stays closed to the account it runs under: nothing else would tell them. */
export async function sayShutOut(): Promise<void> {
  const dataFolder = await trustedDataFolder()
  const shares = new Set(readConfig(dataFolder).folders.flatMap(({ name, path }) => (isShare(path) ? [name] : [])))
  for (const ends = Date.now() + PATIENCE_MS; shares.size > 0 && Date.now() < ends; await pause(LOOK_MS)) {
    const closed = readStatus(dataFolder)?.folders.filter(({ name, problem }) => problem !== null && shares.has(name)) ?? []
    if (closed.length > 0) return explain(new Problem('service_shut_out', { names: closed.map(({ name }) => name).join(', ') }))
  }
}
