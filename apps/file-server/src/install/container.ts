import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { type Config, readConfig, type SharedFolder, withFolders, writeConfig } from '../config/config.ts'
import { DEFAULT_WORKSPACE } from '../config/product.ts'
import { connectServer } from '../link/connect.ts'

export interface ContainerSettings {
  dataFolder: string
  mounts?: string
  env?: Record<string, string | undefined>
}

function mounted(mounts: string, saves: readonly string[]): SharedFolder[] {
  const names = readdirSync(mounts, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map(({ name }) => name)
  return withFolders(names.sort().map((name) => ({ path: join(mounts, name), saves: saves.includes(name) })))
}

const same = ({ folders }: Config, wanted: readonly SharedFolder[]): boolean => JSON.stringify(folders) === JSON.stringify(wanted)

/** Set up again on each start from its mounts and environment. The code is used once; the connection stays in the data folder. */
export async function prepareContainer({ dataFolder, mounts = '/folders', env = process.env }: ContainerSettings): Promise<void> {
  const saves = (env.FILE_SERVER_SAVES ?? '').split(',').map((name) => name.trim()).filter(Boolean)
  const folders = mounted(mounts, saves)
  const config = readConfig(dataFolder)
  if (!config.connection && env.FILE_SERVER_CODE) {
    await connectServer({ dataFolder, workspace: env.FILE_SERVER_WORKSPACE || DEFAULT_WORKSPACE, code: env.FILE_SERVER_CODE, folders })
  } else if (!same(config, folders)) writeConfig(dataFolder, { ...config, folders })
}
