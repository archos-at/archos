import { execFile } from 'node:child_process'
import { access, opendir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { mappedDrives } from '../config/mapped-drives.ts'
import { Problem } from '../config/problem.ts'
import { powershellCall } from '../config/windows-system.ts'
import { byName } from '../folders/names.ts'

export interface Place {
  name: string
  path: string
}

export interface FolderPage {
  path: string
  trail: Place[]
  folders: Place[]
  more: number
}

const MOST_FOLDERS = 400
/** A drive that was switched off answers after minutes, or never. */
const PATIENCE_MS = 10_000
const LETTERS = 'CDEFGHIJKLMNOPQRSTUVWXYZAB'
const MACHINERY = new Set(['proc', 'sys', 'dev', 'run', 'boot', 'lost+found', 'tmp', 'snap'])
const HIDDEN = /^[.$@#~]|^System Volume Information$|^RECYCLER$|^Recovery$/i

const soon = <Value>(work: Promise<Value>, path: string): Promise<Value> =>
  Promise.race([
    work,
    sleep(PATIENCE_MS, undefined, { ref: false }).then(() => {
      throw new Problem('folder_missing', { path })
    }),
  ])

const isThere = (path: string): Promise<boolean> => soon(access(path), path).then(() => true, () => false)

export async function foldersIn(path: string): Promise<FolderPage> {
  try {
    const folders = await soon(namesIn(path), path)
    folders.sort((a, b) => byName(a.name, b.name))
    return { path, trail: trailOf(path), folders: folders.slice(0, MOST_FOLDERS), more: Math.max(0, folders.length - MOST_FOLDERS) }
  } catch (error) {
    if (error instanceof Problem) throw error
    const { code } = error as NodeJS.ErrnoException
    const kind = code === 'EACCES' || code === 'EPERM' ? 'folder_closed' : code === 'ENOTDIR' ? 'not_a_folder' : 'folder_missing'
    throw new Problem(kind, { path }, error)
  }
}

async function namesIn(path: string): Promise<Place[]> {
  const folders: Place[] = []
  const top = dirname(path) === path && process.platform !== 'win32'
  for await (const entry of await opendir(path)) {
    if (entry.isDirectory() && !HIDDEN.test(entry.name) && !(top && MACHINERY.has(entry.name))) folders.push({ name: entry.name, path: join(path, entry.name) })
  }
  return folders
}

export function trailOf(path: string): Place[] {
  const trail: Place[] = []
  for (let at = path; ; at = dirname(at)) {
    trail.unshift({ name: basename(at) || at, path: at })
    if (dirname(at) === at) return trail
  }
}

export async function disks(platform: NodeJS.Platform = process.platform): Promise<Place[]> {
  if (platform === 'win32') {
    const seen = await thoseThere([...LETTERS].map((letter) => ({ name: `${letter}:`, path: `${letter}:\\` })))
    const unseen = mappedDrives().filter(({ letter }) => !seen.some(({ name }) => name === letter))
    return [...seen, ...unseen.map(({ letter, address }) => ({ name: letter, path: address }))]
  }
  const home = { name: basename(homedir()) || 'home', path: homedir() }
  const whole = { name: '/', path: '/' }
  if (platform === 'darwin') return [...(await mountedIn('/Volumes')), home, whole]
  const volumes = Array.from({ length: 12 }, (_, index) => ({ name: `volume${index + 1}`, path: `/volume${index + 1}` }))
  const mounts = await Promise.all(['/srv', '/mnt', '/media', '/folders'].map(mountedIn))
  return [...(await thoseThere(volumes)), ...mounts.flat(), home, whole]
}

const thoseThere = async (places: Place[]): Promise<Place[]> => {
  const there = await Promise.all(places.map(({ path }) => isThere(path)))
  return places.filter((_, index) => there[index])
}

const mountedIn = async (path: string): Promise<Place[]> =>
  (await foldersIn(path).catch(() => null))?.folders.map((place) => ({ name: place.path, path: place.path })) ?? []

/** What this computer already shares with the office: most likely the very folders that are looked for. */
export async function sharedHere(platform: NodeJS.Platform = process.platform): Promise<Place[]> {
  const shares = platform === 'win32' ? await windowsShares().catch(() => []) : sharesInSamba(await readFile('/etc/samba/smb.conf', 'utf8').catch(() => ''))
  return thoseThere(shares)
}

const SHARES_KEY = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Shares'

/** Each share is a value of its own: its name, and among its lines `Path=D:\Projekte`. */
export const SHARES_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$key = Get-Item -LiteralPath $env:FS_SHARES
$shares = @(foreach ($name in $key.GetValueNames()) {
  $path = @($key.GetValue($name)) -like 'Path=*' | Select-Object -First 1
  if ($path) { @{ name = $name; path = $path.Substring(5) } }
})
ConvertTo-Json -Compress -InputObject $shares
`

async function windowsShares(): Promise<Place[]> {
  const { command, args, env } = powershellCall(SHARES_SCRIPT, { FS_SHARES: SHARES_KEY })
  const { stdout } = await promisify(execFile)(command, args, { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8', env })
  return officeShares(JSON.parse(stdout) as Place[])
}

export const officeShares = (shares: readonly Place[]): Place[] =>
  shares.filter(({ name, path }) => !name.endsWith('$') && /^[A-Z]:\\/i.test(path) && !/^[A-Z]:\\Windows\\/i.test(path))

const NOT_AN_OFFICE_SHARE = new Set(['global', 'homes', 'printers', 'print$'])

export function sharesInSamba(settings: string): Place[] {
  const shares: Place[] = []
  let section = ''
  for (const line of settings.split(/\r?\n/)) {
    section = line.match(/^\s*\[(.+)\]\s*$/)?.[1] ?? section
    const path = line.match(/^\s*path\s*=\s*(\/.*?)\s*$/i)?.[1]
    if (path && !path.includes('%') && !NOT_AN_OFFICE_SHARE.has(section.toLowerCase())) shares.push({ name: section, path })
  }
  return shares
}
