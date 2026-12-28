import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { type Config, readConfig, type SharedFolder, withFolders, withHidden, writeConfig } from '../config/config.ts'
import { DEFAULT_WORKSPACE } from '../config/product.ts'
import { connectServer } from '../link/connect.ts'
import { readStatus } from '../link/status.ts'

export interface ContainerSettings {
  dataFolder: string
  mounts?: string
  env?: Record<string, string | undefined>
}

const listed = (names: string | undefined): string[] => (names ?? '').split(',').map((name) => name.trim()).filter(Boolean)

function mounted(mounts: string, saves: readonly string[], hidden: readonly string[]): SharedFolder[] {
  const names = readdirSync(mounts, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map(({ name }) => name)
  return withFolders(names.sort().map((name) => ({ path: join(mounts, name), saves: saves.includes(name) })), hidden)
}

const same = (one: Config, other: Config): boolean => JSON.stringify([one.folders, one.hidden]) === JSON.stringify([other.folders, other.hidden])

/** Set up again on each start from its mounts and environment. The code is used once; the connection stays in the data folder until the workspace ends it. */
export async function prepareContainer({ dataFolder, mounts = '/folders', env = process.env }: ContainerSettings): Promise<void> {
  const before = readConfig(dataFolder)
  const hidden = env.FILE_SERVER_HIDE ? withHidden(listed(env.FILE_SERVER_HIDE), []) : before.hidden
  const config = { ...before, hidden, folders: mounted(mounts, listed(env.FILE_SERVER_SAVES), hidden) }
  if (!same(before, config)) writeConfig(dataFolder, config)
  const ended = config.connection !== null && readStatus(dataFolder)?.state === 'revoked'
  if (!env.FILE_SERVER_CODE || (config.connection && !ended)) return
  try {
    await connectServer({ dataFolder, workspace: env.FILE_SERVER_WORKSPACE || DEFAULT_WORKSPACE, code: env.FILE_SERVER_CODE, folders: config.folders })
  } catch (error) {
    if (!ended) throw error
  }
}
