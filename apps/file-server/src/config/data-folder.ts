import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { PRODUCT_NAME } from './product.ts'
import { system32 } from './windows-system.ts'

export const CONFIG_FILE = 'config.json'

type Environment = Record<string, string | undefined>

export interface Machine {
  platform: NodeJS.Platform
  env: Environment
  home: string
  administrator: boolean
  exists: (path: string) => boolean
}

function isAdministrator(): boolean {
  if (process.platform !== 'win32') return process.getuid?.() === 0
  try {
    readdirSync(system32('config'))
    return true
  } catch {
    return false
  }
}

export const thisMachine = (): Machine => ({
  platform: process.platform,
  env: process.env,
  home: homedir(),
  administrator: isAdministrator(),
  exists: existsSync,
})

export const programFiles = (env: Environment): string => env.ProgramW6432 ?? env.ProgramFiles ?? 'C:\\Program Files'

/** Where the service of this machine keeps its settings, its list of texts and its log: a place in which only an administrator can make a folder. On Windows that is not ProgramData. */
export function machineFolder({ platform, env }: Pick<Machine, 'platform' | 'env'>): string {
  if (platform === 'win32') return win32.join(programFiles(env), PRODUCT_NAME, 'File Server', 'data')
  if (platform === 'darwin') return posix.join('/Library/Application Support', PRODUCT_NAME, 'File Server')
  return '/var/lib/file-server'
}

/** The same for a program somebody runs for themselves, without administrator rights. */
export function personFolder({ platform, env, home }: Pick<Machine, 'platform' | 'env' | 'home'>): string {
  if (platform === 'win32') return win32.join(env.LOCALAPPDATA ?? win32.join(home, 'AppData', 'Local'), PRODUCT_NAME, 'File Server')
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', PRODUCT_NAME, 'File Server')
  return posix.join(env.XDG_DATA_HOME ?? posix.join(home, '.local', 'share'), 'file-server')
}

export function dataFolder(machine: Machine = thisMachine()): string {
  if (machine.env.FILE_SERVER_DATA) return machine.env.FILE_SERVER_DATA
  const shared = machineFolder(machine)
  return machine.administrator || machine.exists(shared) ? shared : personFolder(machine)
}
