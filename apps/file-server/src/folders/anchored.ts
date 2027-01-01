/**
 * @license Derived from pinned-directory.ts and lib.ts of @modelcontextprotocol/server-filesystem 2.6.0
 * (see LICENSE and NOTICE). Changed: only reads and the one creation this program has, run in a
 * helper process of their own, and files are handed on by identity instead of by descriptor.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const onWindows = (): boolean => process.platform === 'win32'

export interface Identity {
  dev: number
  ino: number
  size: number
  mtimeMs: number
}

export const identityOf = (stats: fs.Stats): Identity => ({ dev: stats.dev, ino: stats.ino, size: stats.size, mtimeMs: stats.mtimeMs })

export const isSameFile = (one: Identity, other: Identity): boolean =>
  one.ino === other.ino && one.dev === other.dev && one.size === other.size && one.mtimeMs === other.mtimeMs

export class DirectoryChanged extends Error {
  readonly code = 'ECHANGED'

  constructor(directory: string) {
    super(`A directory on the path changed during the operation: ${directory}`)
  }
}

const DATA_VOLUME = '/System/Volumes/Data'
const withoutDataVolume = (directory: string): string => (directory.startsWith(`${DATA_VOLUME}/`) ? directory.slice(DATA_VOLUME.length) : directory)

export const isSameDirectory = (cwd: string, directory: string, platform: string = process.platform): boolean =>
  platform === 'darwin' ? withoutDataVolume(cwd) === withoutDataVolume(directory) : cwd === directory

export const isSameOnWindows = (one: string, other: string): boolean => path.win32.join(one, '\\') === path.win32.join(other, '\\')

export const isTop = (real: string, { dirname }: Pick<path.PlatformPath, 'dirname'> = path): boolean => dirname(real) === real

function provenOnWindows(directory: string): { dev: number; ino: number } {
  const found = fs.lstatSync(directory)
  if (!found.isDirectory() || !isSameOnWindows(fs.realpathSync.native(directory), directory)) throw new DirectoryChanged(directory)
  return found
}

function insideOnWindows<T>(directory: string, action: (at: (name: string) => string) => T): T {
  const before = provenOnWindows(directory)
  const result = action((name) => (name === '.' ? directory : path.join(directory, name)))
  const after = provenOnWindows(directory)
  if (after.dev !== before.dev || after.ino !== before.ino) throw new DirectoryChanged(directory)
  return result
}

export function inDirectory<T>(directory: string, action: (at: (name: string) => string) => T): T {
  if (onWindows()) return insideOnWindows(directory, action)
  const previous = whereItStands()
  process.chdir(directory)
  try {
    if (!isSameDirectory(process.cwd(), directory)) throw new DirectoryChanged(directory)
    return action((name) => (name === '.' ? '.' : `./${name}`))
  } finally {
    goBack(previous)
  }
}

function goBack(directory: string): void {
  try {
    process.chdir(directory)
  } catch {
    process.chdir('/')
  }
}

function whereItStands(): string {
  try {
    return process.cwd()
  } catch {
    return '/'
  }
}

export const readDirectoryInPlace = (at: (name: string) => string): fs.Dirent[] => fs.readdirSync(at('.'), { withFileTypes: true })

export function statInPlace(real: string): fs.Stats {
  if (isTop(real)) return fs.lstatSync(real)
  const name = path.basename(real)
  return inDirectory(path.dirname(real), (at) => fs.lstatSync(at(name)))
}

/** The same for a folder however it is renamed or moved on its disk, and another one for whatever takes its place. Null where the disk does not say when a folder was made: its number alone is given out again. */
export function folderIdOf(real: string): string | null {
  const lasting = (stats: fs.BigIntStats): string | null =>
    stats.isDirectory() && stats.ino > 0n && stats.birthtimeNs > 0n ? createHash('sha256').update(`${stats.ino}:${stats.birthtimeNs}`).digest('hex').slice(0, 32) : null
  try {
    if (isTop(real)) return lasting(fs.lstatSync(real, { bigint: true }))
    const name = path.basename(real)
    return inDirectory(path.dirname(real), (at) => lasting(fs.lstatSync(at(name), { bigint: true })))
  } catch {
    return null
  }
}

const READ_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)

export async function openProven(real: string, identity: Identity): Promise<fs.promises.FileHandle> {
  const handle = await fs.promises.open(real, READ_FLAGS)
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || !isSameFile(identityOf(opened), identity)) throw new DirectoryChanged(path.dirname(real))
    return handle
  } catch (error) {
    await handle.close()
    throw error
  }
}

const COPY_BYTES = 4 * 1024 * 1024

function copyInto(target: number, source: number): void {
  const buffer = Buffer.allocUnsafe(COPY_BYTES)
  for (let read = fs.readSync(source, buffer); read > 0; read = fs.readSync(source, buffer)) {
    for (let written = 0; written < read; ) written += fs.writeSync(target, buffer, written, read - written)
  }
}

function nameFinished(draft: string, name: string): void {
  try {
    fs.linkSync(draft, name)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error
    fs.closeSync(fs.openSync(name, 'wx', 0o666))
    try {
      fs.renameSync(draft, name)
    } catch (failed) {
      fs.rmSync(name, { force: true })
      throw failed
    }
  }
}

export function createInDirectory(directory: string, { name, draft, from }: { name: string; draft: string; from: string }): fs.Stats {
  const source = fs.openSync(from, 'r')
  try {
    return inDirectory(directory, (at) => {
      const target = fs.openSync(at(draft), 'wx', 0o666)
      try {
        try {
          copyInto(target, source)
          fs.fsyncSync(target)
        } finally {
          fs.closeSync(target)
        }
        nameFinished(at(draft), at(name))
        return fs.lstatSync(at(name))
      } finally {
        fs.rmSync(at(draft), { force: true })
      }
    })
  } finally {
    fs.closeSync(source)
  }
}
