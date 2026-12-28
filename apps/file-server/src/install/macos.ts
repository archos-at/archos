import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { Problem } from '../config/problem.ts'
import { privateFolder } from '../config/private-file.ts'
import { MAC_LABEL, type Managed, type Places, type Scope, type ServiceState } from './places.ts'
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

function needsRights(scope: Scope): void {
  if (scope === 'machine' && process.getuid?.() !== 0) throw new Problem('no_rights', { path: '/Library/LaunchDaemons' })
}

export async function installOnMac({ scope, places }: Managed): Promise<void> {
  needsRights(scope)
  await unload(scope)
  await placeProgram(places)
  privateFolder(places.dataFolder)
  mkdirSync(dirname(places.service), { recursive: true })
  writeFileSync(places.service, daemon(places), { mode: 0o644 })
  placeShortcut(places)
  await must('launchctl', ['enable', `${domain(scope)}/${MAC_LABEL}`])
  await must('launchctl', ['bootstrap', domain(scope), places.service])
}

export async function removeFromMac({ scope, places }: Managed): Promise<void> {
  needsRights(scope)
  await unload(scope)
  rmSync(places.service, { force: true })
  removeProgram(places)
}

/** `bootout` answers before the daemon is gone, and the next `bootstrap` would fail until then. */
async function unload(scope: Scope): Promise<void> {
  await ask('launchctl', ['bootout', `${domain(scope)}/${MAC_LABEL}`])
  for (let tries = 0; tries < GONE_TRIES && (await isLoaded(scope)); tries += 1) await sleep(GONE_WAIT_MS)
}

const isLoaded = async (scope: Scope): Promise<boolean> => (await ask('launchctl', ['print', `${domain(scope)}/${MAC_LABEL}`])).code === 0

export async function macState({ scope, places }: Managed): Promise<ServiceState> {
  if (!existsSync(places.service)) return 'absent'
  const { code, said } = await ask('launchctl', ['print', `${domain(scope)}/${MAC_LABEL}`])
  return code === 0 && /state = running/.test(said) ? 'running' : 'stopped'
}
