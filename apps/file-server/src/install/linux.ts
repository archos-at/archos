import { chmodSync, existsSync, lchownSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { readConfig } from '../config/config.ts'
import { readIfThere } from '../config/private-file.ts'
import { Problem } from '../config/problem.ts'
import { type Managed, type Places, type Scope, SERVICE_NAME, SERVICE_TITLE } from './places.ts'
import { placeProgram, placeShortcut, removeProgram } from './program-file.ts'
import { ask, must } from './system.ts'

const UNIT = `${SERVICE_NAME}.service`
const SERVICE_USER = SERVICE_NAME

const quotedForUnit = (value: string): string => `"${value.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`

const HARDENED = [
  'NoNewPrivileges=yes',
  'ProtectSystem=strict',
  'ProtectHome=read-only',
  'PrivateDevices=yes',
  'ProtectClock=yes',
  'ProtectControlGroups=yes',
  'ProtectHostname=yes',
  'ProtectKernelLogs=yes',
  'ProtectKernelModules=yes',
  'ProtectKernelTunables=yes',
  'ProtectProc=invisible',
  'RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK',
  'RestrictNamespaces=yes',
  'RestrictRealtime=yes',
  'RestrictSUIDSGID=yes',
  'LockPersonality=yes',
  'SystemCallArchitectures=native',
  'SystemCallFilter=@system-service',
  'SystemCallErrorNumber=EPERM',
]

export interface UnitContent {
  scope: Scope
  places: Pick<Places, 'program' | 'dataFolder'>
  folders: readonly { path: string; saves: boolean }[]
  /** This installation let the person's services run while nobody is signed in, so removing it ends that. */
  lingers?: boolean
}

const LINGERS = 'X-Lingers=yes'

export function unit({ scope, places, folders, lingers = false }: UnitContent): string {
  const machine = scope === 'machine'
  const writable = folders.filter(({ saves }) => saves).map(({ path }) => path)
  const sharesFromTmp = folders.some(({ path }) => /^\/(?:var\/)?tmp(?:\/|$)/.test(path))
  const reads = ['CAP_DAC_READ_SEARCH', ...(writable.length > 0 ? ['CAP_DAC_OVERRIDE'] : [])].join(' ')
  return `${[
    '[Unit]',
    `Description=${SERVICE_TITLE}`,
    ...(machine ? ['Wants=network-online.target', 'After=network-online.target remote-fs.target'] : []),
    'StartLimitIntervalSec=0',
    ...(lingers ? [LINGERS] : []),
    '',
    '[Service]',
    `ExecStart=${quotedForUnit(places.program)} supervise`,
    `Environment=${quotedForUnit(`FILE_SERVER_DATA=${places.dataFolder}`)}`,
    'Restart=always',
    'RestartSec=2',
    'KillMode=mixed',
    'TimeoutStopSec=30',
    'TasksMax=256',
    'UMask=0002',
    ...(machine
      ? [
          `User=${SERVICE_USER}`,
          `Group=${SERVICE_USER}`,
          `AmbientCapabilities=${reads}`,
          `CapabilityBoundingSet=${reads}`,
          ...HARDENED,
          ...(sharesFromTmp ? [] : ['PrivateTmp=yes']),
          `ReadWritePaths=${[places.dataFolder, ...writable].map((path) => quotedForUnit(path).replace('"', '"-')).join(' ')}`,
        ]
      : ['NoNewPrivileges=yes']),
    '',
    '[Install]',
    `WantedBy=${machine ? 'multi-user.target' : 'default.target'}`,
  ].join('\n')}\n`
}

const systemctl = (scope: Scope, ...args: string[]): readonly string[] => [...(scope === 'person' ? ['--user'] : []), ...args]

async function needsSystemd(scope: Scope): Promise<void> {
  if (scope === 'machine' && process.getuid?.() !== 0) throw new Problem('no_rights', { path: '/etc/systemd/system' })
  if (scope === 'machine' && !existsSync('/run/systemd/system')) throw new Problem('no_service_manager', { command: 'systemd' })
  const { code, said } = await ask('systemctl', systemctl(scope, 'show', '--property=Version'))
  if (code !== 0) throw new Problem('no_service_manager', { command: 'systemd', said })
}

export async function installOnLinux({ scope, places }: Managed): Promise<void> {
  await needsSystemd(scope)
  const { folders } = readConfig(places.dataFolder)
  const before = readIfThere(places.service)
  const lingers = scope === 'person' && (before?.includes(LINGERS) || (await startLingering()))
  if (before !== null) await ask('systemctl', systemctl(scope, 'stop', UNIT))
  await placeProgram(places)
  if (scope === 'machine') await handToServiceUser(places.dataFolder)
  else mkdirSync(places.dataFolder, { recursive: true, mode: 0o700 })
  mkdirSync(dirname(places.service), { recursive: true })
  writeFileSync(places.service, unit({ scope, places, folders, lingers }), { mode: 0o644 })
  placeShortcut(places)
  await must('systemctl', systemctl(scope, 'daemon-reload'))
  await must('systemctl', systemctl(scope, 'enable', UNIT))
  await must('systemctl', systemctl(scope, 'restart', UNIT))
}

/** The unit that lets the service write where the settings now say, or null when it stays as it is: only that of a whole computer names folders. */
export function renewedUnit(before: string | null, { scope, places, folders }: UnitContent): string | null {
  if (before === null || scope === 'person') return null
  const after = unit({ scope, places, folders, lingers: before.includes(LINGERS) })
  const writes = (text: string): string[] => text.split('\n').filter((line) => /^(?:ReadWritePaths|AmbientCapabilities|PrivateTmp)=/.test(line))
  return writes(before).join() === writes(after).join() ? null : after
}

export async function renewOnLinux({ scope, places }: Managed): Promise<boolean> {
  const after = renewedUnit(readIfThere(places.service), { scope, places, folders: readConfig(places.dataFolder).folders })
  if (after === null) return false
  writeFileSync(places.service, after, { mode: 0o644 })
  await must('systemctl', systemctl(scope, 'daemon-reload'))
  await must('systemctl', systemctl(scope, 'try-restart', UNIT))
  return true
}

export async function removeFromLinux({ scope, places }: Managed): Promise<void> {
  await needsSystemd(scope)
  const before = readIfThere(places.service)
  if (before !== null) await ask('systemctl', systemctl(scope, 'disable', '--now', UNIT))
  rmSync(places.service, { force: true })
  await ask('systemctl', systemctl(scope, 'daemon-reload'))
  await ask('systemctl', systemctl(scope, 'reset-failed', UNIT))
  removeProgram(places)
  if (before?.includes(LINGERS)) await ask('loginctl', ['disable-linger', userInfo().username])
  if (scope === 'machine' && (await serviceUser()) !== null) await ask('userdel', [SERVICE_USER])
}

async function startLingering(): Promise<boolean> {
  const { username } = userInfo()
  if ((await ask('loginctl', ['show-user', username, '--property=Linger', '--value'])).said === 'yes') return false
  return (await ask('loginctl', ['enable-linger', username])).code === 0
}

interface User {
  uid: number
  gid: number
}

export async function serviceUser(): Promise<User | null> {
  const [uid, gid] = await Promise.all([ask('id', ['-u', SERVICE_USER]), ask('id', ['-g', SERVICE_USER])])
  return uid.code === 0 && gid.code === 0 ? { uid: Number(uid.said), gid: Number(gid.said) } : null
}

async function handToServiceUser(dataFolder: string): Promise<void> {
  if ((await serviceUser()) === null) {
    await must('useradd', ['--system', '--user-group', '--no-create-home', '--home-dir', dataFolder, '--shell', '/usr/sbin/nologin', '--comment', SERVICE_TITLE, SERVICE_USER])
  }
  const owner = await serviceUser()
  if (!owner) throw new Problem('service_refused', { command: 'useradd', said: SERVICE_USER })
  mkdirSync(dataFolder, { recursive: true, mode: 0o700 })
  chmodSync(dataFolder, 0o700)
  const isHandedOver = lstatSync(dataFolder).uid === owner.uid
  if (!isHandedOver) handOver(dataFolder, owner)
}

/** The folder itself last: until then only root can put anything into it, and afterwards root changes nothing in it again. */
function handOver(path: string, owner: User): void {
  if (lstatSync(path).isDirectory()) for (const name of readdirSync(path)) handOver(join(path, name), owner)
  lchownSync(path, owner.uid, owner.gid)
}
