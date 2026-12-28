import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { PROGRAM_VERSION } from '../config/product.ts'
import { readVersions } from '../update/versions.ts'
import { linuxState } from './linux.ts'
import { macState } from './macos.ts'
import { type Managed, PLACES, type Scope, type ServiceState } from './places.ts'
import { windowsState } from './windows.ts'

export interface ServiceStatus {
  state: ServiceState
  scope: Scope
  version: string | null
  program: string
  dataFolder: string
}

export async function statusOf(scope: Scope): Promise<ServiceStatus> {
  const places = PLACES(scope)
  const state = !existsSync(places.program) ? 'absent' : await stateOf({ scope, places })
  const version = state === 'absent' ? null : (readVersions(places.dataFolder).current?.version ?? (await versionOf(places.program)))
  return { state, scope, version, program: places.program, dataFolder: places.dataFolder }
}

const stateOf = (managed: Managed): Promise<ServiceState> =>
  process.platform === 'win32' ? windowsState(managed) : process.platform === 'darwin' ? macState(managed) : linuxState(managed)

const PATIENCE_MS = 60_000

/** What a program file says it is, or null when it does not start. */
export async function versionOf(program: string): Promise<string | null> {
  if (program === process.execPath) return PROGRAM_VERSION
  try {
    const { stdout } = await promisify(execFile)(program, ['--version'], { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8' })
    return /\d+(?:\.\d+){1,3}/.exec(stdout)?.[0] ?? null
  } catch {
    return null
  }
}
