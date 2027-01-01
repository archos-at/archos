import { basename, join, resolve, sep, win32 } from 'node:path'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { z } from 'zod'
import { CONFIG_FILE } from './data-folder.ts'
import { withoutUnseenLetter } from './mapped-drives.ts'
import { hider, segmentsOf, spellingKey } from '../folders/names.ts'
import { Problem, type ProblemKind } from './problem.ts'
import { readIfThere, writePrivateFile } from './private-file.ts'

const sharedFolderSchema = z.object({ name: z.string().min(1).max(200), path: z.string().min(1), saves: z.boolean() })
export type SharedFolder = z.infer<typeof sharedFolderSchema>

const connectionSchema = z.object({
  workspace: z.string(),
  token: z.string(),
  organizationName: z.string().nullable(),
  connectedAt: z.string(),
})
export type Connection = z.infer<typeof connectionSchema>

const configSchema = z.object({
  connection: connectionSchema.nullable().default(null),
  folders: z.array(sharedFolderSchema).default([]),
  hidden: z.array(z.string().min(1)).default([]),
  /** The office's proxy, noted when somebody connected: the service itself runs without that person's settings. */
  proxy: z.string().nullable().default(null),
})
export type Config = z.infer<typeof configSchema>

const MOST_FOLDERS = 100

export const configPath = (dataFolder: string): string => join(dataFolder, CONFIG_FILE)

export function readConfig(dataFolder: string): Config {
  const path = configPath(dataFolder)
  let content: string | null
  try {
    content = readIfThere(path)
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'EACCES' || code === 'EPERM') throw new Problem('closed', { path })
    throw error
  }
  if (content === null) return configSchema.parse({})
  try {
    return configSchema.parse(JSON.parse(content))
  } catch {
    throw new Problem('config_broken', { path })
  }
}

export function writeConfig(dataFolder: string, config: Config): void {
  const path = configPath(dataFolder)
  try {
    writePrivateFile(path, `${JSON.stringify(config, null, 2)}\n`)
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') throw new Problem('no_rights', { path })
    throw error
  }
}

const comparable = (path: string): string => (process.platform === 'win32' || process.platform === 'darwin' ? path.toLowerCase() : path)
const withSeparator = (path: string): string => (path.endsWith(sep) ? path : path + sep)
const holds = (outer: string, inner: string): boolean => withSeparator(comparable(inner)).startsWith(withSeparator(comparable(outer)))

export function nameOf(path: string): string {
  const own = basename(resolve(path))
  return own || `Disk ${path.replace(/[^A-Za-z0-9]/g, '') || '/'}`.replace('/', 'root')
}

function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((other) => other.normalize('NFC').toLowerCase()))
  let candidate = name
  for (let number = 2; used.has(candidate.normalize('NFC').toLowerCase()); number += 1) candidate = `${name} (${number})`
  return candidate
}

export interface WantedFolder {
  path: string
  name?: string
  saves?: boolean
}

/** Checks a folder on this disk and adds it. Two shared folders never overlap, so a file has one address. */
export function withFolder(folders: readonly SharedFolder[], wanted: WantedFolder, hidden: readonly string[] = []): SharedFolder[] {
  const written = withoutUnseenLetter(wanted.path)
  const path = resolve(written)
  let real: string
  let stored = path
  try {
    if (!statSync(path).isDirectory()) throw new Problem('not_a_folder', { path })
    real = realpathSync(path)
    stored = networkAddress(path)
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem(whyNotOpen(written, (error as NodeJS.ErrnoException).code), { path: isShare(written) ? written : path, drive: written.slice(0, 2) })
  }
  return joined(folders, { ...wanted, path, real, stored }, hidden)
}

export function withUnopenedShare(folders: readonly SharedFolder[], written: string, hidden: readonly string[] = []): SharedFolder[] {
  const path = win32.resolve(written)
  const name = freeName(win32.basename(path), folders.map((folder) => folder.name))
  return joined(folders, { path, name, real: path, stored: path }, hidden)
}

export const isShare = (path: string): boolean => /^\\\\[^\\/?.][^\\/]*\\+[^\\]/.test(path)

function whyNotOpen(path: string, code: string | undefined): ProblemKind {
  const { root } = win32.parse(path)
  if (isShare(path) && !(code === 'ENOENT' && existsSync(root))) return 'share_closed'
  if (process.platform === 'win32' && /^[a-z]:/i.test(path) && !existsSync(root)) return 'drive_missing'
  return code === 'EACCES' || code === 'EPERM' ? 'folder_closed' : 'folder_missing'
}

interface FoundFolder extends WantedFolder {
  real: string
  stored: string
}

function joined(folders: readonly SharedFolder[], { path, real, stored, ...wanted }: FoundFolder, hidden: readonly string[]): SharedFolder[] {
  if (folders.length >= MOST_FOLDERS) throw new Problem('too_many_folders', { path })
  for (const other of folders) {
    const otherReal = realOrAsWritten(other.path)
    if (holds(otherReal, real) || holds(real, otherReal)) throw new Problem('folders_overlap', { path, other: other.path })
  }
  const taken = folders.map(({ name }) => name)
  const name = wanted.name?.trim()
  if (name !== undefined && (name === '' || name.length > 200 || /[\\/]/.test(name))) throw new Problem('folder_name', { name })
  if (name !== undefined && freeName(name, taken) !== name) throw new Problem('name_taken', { name })
  const folder = { name: name ?? freeName(nameOf(stored), taken), path: stored, saves: wanted.saves ?? false }
  refuseSharedAndHidden([folder], hidden)
  return [...folders, folder]
}

export const isHidden = (hidden: readonly string[], name: string): boolean => hider(hidden)(name)

function refuseSharedAndHidden(folders: readonly SharedFolder[], hidden: readonly string[]): void {
  const both = folders.find(({ name, path }) => isHidden(hidden, name) || isHidden(hidden, nameOf(path)))
  if (both) throw new Problem('shared_and_hidden', { name: both.name })
}

export function withHidden(names: readonly string[], folders: readonly SharedFolder[]): string[] {
  const hidden: string[] = []
  for (const name of names) {
    if (name.includes('*') || segmentsOf(name)?.length !== 1 || spellingKey(name).trim() === '') throw new Problem('hidden_name', { name })
    if (!isHidden(hidden, name)) hidden.push(name)
  }
  refuseSharedAndHidden(folders, hidden)
  return hidden
}

/** A mapped drive letter belongs to the person who is signed in; the service only finds the share's own address. */
function networkAddress(path: string): string {
  if (process.platform !== 'win32' || !/^[a-z]:/i.test(path)) return path
  const final = realpathSync.native(path)
  return final.startsWith('\\\\') ? final : path
}

function realOrAsWritten(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

export function withFolders(wanted: readonly WantedFolder[], hidden: readonly string[] = []): SharedFolder[] {
  return wanted.reduce<SharedFolder[]>((folders, folder) => withFolder(folders, folder, hidden), [])
}
