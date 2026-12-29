import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { readConfig } from '../config/config.ts'
import { CONFIG_FILE } from '../config/data-folder.ts'
import { MACHINE_ID_FILE } from '../config/machine.ts'
import { Problem } from '../config/problem.ts'
import { privateFolder } from '../config/private-file.ts'
import { MAC_LABEL, type Managed, PLACES, type Places, placesOn, type Scope } from './places.ts'
import { placeProgram, placeShortcut, removeProgram } from './program-file.ts'
import { ask, must } from './system.ts'

const GONE_TRIES = 60
const GONE_WAIT_MS = 500

const escaped = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const daemon = ({ program, dataFolder }: Pick<Places, 'program' | 'dataFolder'>): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MAC_LABEL}</string>
  <key>ProgramArguments</key><array><string>${escaped(program)}</string><string>supervise</string></array>
  <key>EnvironmentVariables</key><dict><key>FILE_SERVER_DATA</key><string>${escaped(dataFolder)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ExitTimeOut</key><integer>30</integer>
  <key>HardResourceLimits</key><dict><key>NumberOfFiles</key><integer>16384</integer></dict>
  <key>SoftResourceLimits</key><dict><key>NumberOfFiles</key><integer>16384</integer></dict>
</dict>
</plist>
`

const domain = (scope: Scope): string => (scope === 'machine' ? 'system' : `gui/${process.getuid?.()}`)

export const quotedForShell = (value: string): string => (/^[\w./:=-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`)

export interface OnMac {
  program: string
  /** Has the person's own copy serve the whole computer from then on. */
  forEverybody: string
}
export const onMac = (scope: Scope): OnMac | undefined => {
  if (process.platform !== 'darwin') return undefined
  const { program } = PLACES(scope)
  return { program, forEverybody: `sudo ${quotedForShell(program)} install` }
}

function needsRights(scope: Scope): void {
  if (scope === 'machine' && process.getuid?.() !== 0) throw new Problem('no_rights', { path: '/Library/LaunchDaemons' })
}

export async function installOnMac({ scope, places }: Managed): Promise<void> {
  needsRights(scope)
  await unload(domain(scope))
  const own = scope === 'machine' ? await takenOver(places) : null
  await placeProgram(places)
  privateFolder(places.dataFolder)
  mkdirSync(dirname(places.service), { recursive: true })
  writeFileSync(places.service, daemon(places), { mode: 0o644 })
  placeShortcut(places)
  await must('launchctl', ['enable', `${domain(scope)}/${MAC_LABEL}`])
  await must('launchctl', ['bootstrap', domain(scope), places.service])
  if (own) removeInstalled(own)
}

/** When the copy somebody set up for themselves is asked to serve the whole computer, it ends and its settings move. Whoever is connected already keeps their own. */
export async function takenOver({ dataFolder }: Pick<Places, 'dataFolder'>, program = process.execPath): Promise<Places | null> {
  const home = join(dirname(program), '../../..')
  const own = placesOn('person', { platform: 'darwin', env: {}, home })
  if (program !== own.program || !existsSync(own.dataFolder) || readConfig(dataFolder).connection) return null
  await unload(`gui/${lstatSync(own.dataFolder).uid}`)
  privateFolder(dataFolder)
  for (const file of [CONFIG_FILE, MACHINE_ID_FILE]) if (existsSync(join(own.dataFolder, file))) copyFileSync(join(own.dataFolder, file), join(dataFolder, file))
  return own
}

function removeInstalled(places: Places): void {
  rmSync(places.service, { force: true })
  removeProgram(places)
}

export async function removeFromMac({ scope, places }: Managed): Promise<void> {
  needsRights(scope)
  await unload(domain(scope))
  removeInstalled(places)
}

/** `bootout` answers before the daemon is gone, and the next `bootstrap` would fail until then. */
async function unload(from: string): Promise<void> {
  await ask('launchctl', ['bootout', `${from}/${MAC_LABEL}`])
  for (let tries = 0; tries < GONE_TRIES && (await isLoaded(from)); tries += 1) await sleep(GONE_WAIT_MS)
}

const isLoaded = async (from: string): Promise<boolean> => (await ask('launchctl', ['print', `${from}/${MAC_LABEL}`])).code === 0
