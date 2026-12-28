import { basename, join, resolve, sep } from 'node:path'
import { realpathSync, statSync } from 'node:fs'
import { z } from 'zod'
import { CONFIG_FILE } from './data-folder.ts'
import { Problem } from './problem.ts'
import { readIfThere, writePrivateFile } from './private-file.ts'

export const sharedFolderSchema = z.object({ name: z.string().min(1).max(200), path: z.string().min(1), saves: z.boolean() })
export type SharedFolder = z.infer<typeof sharedFolderSchema>

export const connectionSchema = z.object({
  workspace: z.string(),
  token: z.string(),
  organizationName: z.string().nullable(),
  connectedAt: z.string(),
})
export type Connection = z.infer<typeof connectionSchema>

export const configSchema = z.object({
  connection: connectionSchema.nullable().default(null),
  folders: z.array(sharedFolderSchema).default([]),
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
    if (code === 'EACCES' || code === 'EPERM') throw new Problem('no_rights', { path })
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

/** The name a shared folder gets when nobody gave one: its own, or for a whole disk `Disk D`. */
export function nameOf(path: string): string {
  const own = basename(resolve(path))
  return own || `Disk ${path.replace(/[^A-Za-z0-9]/g, '') || '/'}`.replace('/', 'root')
}

export function freeName(name: string, taken: readonly string[]): string {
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
export function withFolder(folders: readonly SharedFolder[], wanted: WantedFolder): SharedFolder[] {
  const path = resolve(wanted.path)
  let real: string
  let stored = path
  try {
    if (!statSync(path).isDirectory()) throw new Problem('not_a_folder', { path })
    real = realpathSync(path)
    stored = networkAddress(path)
  } catch (error) {
    if (error instanceof Problem) throw error
    const { code } = error as NodeJS.ErrnoException
    throw new Problem(code === 'EACCES' || code === 'EPERM' ? 'folder_closed' : 'folder_missing', { path })
  }
  if (folders.length >= MOST_FOLDERS) throw new Problem('too_many_folders', { path })
  for (const other of folders) {
    const otherReal = realOrAsWritten(other.path)
    if (holds(otherReal, real) || holds(real, otherReal)) throw new Problem('folders_overlap', { path, other: other.path })
  }
  const taken = folders.map(({ name }) => name)
  const name = wanted.name?.trim()
  if (name !== undefined && (name === '' || name.length > 200 || /[\\/]/.test(name))) throw new Problem('folder_name', { name })
  if (name !== undefined && freeName(name, taken) !== name) throw new Problem('name_taken', { name })
  return [...folders, { name: name ?? freeName(nameOf(path), taken), path: stored, saves: wanted.saves ?? false }]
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

export function withFolders(wanted: readonly WantedFolder[]): SharedFolder[] {
  return wanted.reduce<SharedFolder[]>((folders, folder) => withFolder(folders, folder), [])
}
