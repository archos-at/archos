import { existsSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { type Machine, machineFolder, personFolder, programFiles, thisMachine } from '../config/data-folder.ts'
import identity from '../config/identity.json' with { type: 'json' }
import { PRODUCT_NAME } from '../config/product.ts'

/** `machine`: starts with the computer. `person`: belongs to whoever installed it, without administrator rights. */
export type Scope = 'machine' | 'person'

export interface Places {
  /** The program the system starts. It never changes itself; later versions lie in the data folder. */
  program: string
  dataFolder: string
  service: string
  shortcut: string | null
}

export interface Managed {
  scope: Scope
  places: Places
  account?: { name: string; password: string }
}

export const SERVICE_NAME = 'file-server'
export const SERVICE_TITLE = `${PRODUCT_NAME} File Server`
export const PUBLISHER: string = identity.legalEntity
export const WEBSITE = `https://${identity.domain}`
export const MAC_LABEL = [...identity.domain.split('.').reverse(), SERVICE_NAME].join('.')

type Where = Pick<Machine, 'platform' | 'env' | 'home'>

export function placesOn(scope: Scope, { platform, env, home }: Where): Places {
  const shared = scope === 'machine'
  const data = env.FILE_SERVER_DATA || (shared ? machineFolder({ platform, env }) : personFolder({ platform, env, home }))
  if (platform === 'win32') {
    const programs = shared ? programFiles(env) : win32.join(env.LOCALAPPDATA ?? home, 'Programs')
    return { program: win32.join(programs, PRODUCT_NAME, 'File Server', `${SERVICE_NAME}.exe`), dataFolder: data, service: SERVICE_TITLE, shortcut: null }
  }
  if (platform === 'darwin') {
    const daemon = shared ? '/Library/LaunchDaemons' : posix.join(home, 'Library/LaunchAgents')
    const own = shared ? '/usr/local' : posix.join(home, '.local')
    return { program: posix.join(own, 'lib', SERVICE_NAME, SERVICE_NAME), dataFolder: data, service: posix.join(daemon, `${MAC_LABEL}.plist`), shortcut: posix.join(own, 'bin', SERVICE_NAME) }
  }
  const units = shared ? '/etc/systemd/system' : posix.join(env.XDG_CONFIG_HOME || posix.join(home, '.config'), 'systemd/user')
  return {
    program: shared ? posix.join('/opt', SERVICE_NAME, SERVICE_NAME) : posix.join(home, '.local/lib', SERVICE_NAME, SERVICE_NAME),
    dataFolder: data,
    service: posix.join(units, `${SERVICE_NAME}.service`),
    shortcut: shared ? posix.join('/usr/local/bin', SERVICE_NAME) : posix.join(home, '.local/bin', SERVICE_NAME),
  }
}

export const PLACES = (scope: Scope): Places => placesOn(scope, thisMachine())

export const servesOnlyOnePerson = (): boolean => scopeHere() === 'person' && existsSync(PLACES('person').service)

/** An installation for the whole computer is the one meant, whoever asks. */
export function scopeHere(): Scope {
  const machine = thisMachine()
  if (machine.platform === 'win32' || machine.administrator) return 'machine'
  return existsSync(placesOn('machine', machine).program) ? 'machine' : 'person'
}
