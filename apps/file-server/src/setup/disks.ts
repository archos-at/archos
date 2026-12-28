import { execFile } from 'node:child_process'
import { access, opendir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { Problem } from '../config/problem.ts'

export interface Place {
  name: string
  path: string
}

export interface FolderPage {
  path: string
  /** From the disk down to this folder. */
  trail: Place[]
  folders: Place[]
  /** More folders than are shown. */
  more: number
}

const MOST_FOLDERS = 400
/** A drive that was switched off answers after minutes, or never. */
const PATIENCE_MS = 10_000
const LETTERS = 'CDEFGHIJKLMNOPQRSTUVWXYZAB'
const MACHINERY = new Set(['proc', 'sys', 'dev', 'run', 'boot', 'lost+found', 'tmp', 'snap'])
const HIDDEN = /^[.$@#~]|^System Volume Information$|^RECYCLER$|^Recovery$/i
const inOrder = new Intl.Collator('de', { numeric: true, sensitivity: 'base' }).compare

const soon = <Value>(work: Promise<Value>, path: string): Promise<Value> =>
  Promise.race([
    work,
    sleep(PATIENCE_MS, undefined, { ref: false }).then(() => {
      throw new Problem('folder_missing', { path })
    }),
  ])

const isThere = (path: string): Promise<boolean> => soon(access(path), path).then(() => true, () => false)

/** The folder's own folders, without what belongs to the system. */
export async function foldersIn(path: string): Promise<FolderPage> {
  try {
    const folders = await soon(namesIn(path), path)
    folders.sort((a, b) => inOrder(a.name, b.name))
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

/** Where looking begins: the disks, and on Linux the places where they are usually mounted. */
export async function disks(platform: NodeJS.Platform = process.platform): Promise<Place[]> {
  if (platform === 'win32') return thoseThere([...LETTERS].map((letter) => ({ name: `${letter}:`, path: `${letter}:\\` })))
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
  const shares = platform === 'win32' ? await windowsShares() : sharesInSamba(await readFile('/etc/samba/smb.conf', 'utf8').catch(() => ''))
  return thoseThere(shares)
}

const SHARES_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Shares'

async function windowsShares(): Promise<Place[]> {
  const listed = await promisify(execFile)('reg', ['query', SHARES_KEY], { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8' }).catch(() => ({ stdout: '' }))
  return sharesInRegistry(listed.stdout)
}

/** One line per share: its name, REG_MULTI_SZ, then `Path=D:\Projekte` among the parts that `\0` divides. */
export function sharesInRegistry(listed: string): Place[] {
  return listed.split(/\r?\n/).flatMap((line) => {
    const [, name, parts] = line.match(/^\s+(.+?)\s+REG_MULTI_SZ\s+(.*)$/) ?? []
    const path = parts?.split('\\0').find((part) => part.startsWith('Path='))?.slice('Path='.length)
    const ordinary = name && path && !name.endsWith('$') && /^[A-Z]:\\/i.test(path) && !/^[A-Z]:\\Windows\\/i.test(path)
    return ordinary ? [{ name, path }] : []
  })
}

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
