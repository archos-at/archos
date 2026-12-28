// Derived from pinned-directory.ts and lib.ts of @modelcontextprotocol/server-filesystem 2.6.0
// (see LICENSE and NOTICE). Changed: only reads and the one creation this program has, run in a
// helper process of their own, and files are handed on by identity instead of by descriptor.
//
// A path that was checked is resolved again when it is used, and a directory on it swapped for a
// link in between would lead somewhere else. So the process enters the directory, reads back where
// it really is, and only then acts on names relative to it: the working directory holds the
// directory itself, whatever happens to its path. Everything between entering and leaving is
// synchronous. On Windows the working directory is only a string (and ends at 260 characters), so
// there the directory is proven before and after by its real path and its file id, which narrows
// the race without closing it.
import fs from 'node:fs'
import path from 'node:path'

const onWindows = (): boolean => process.platform === 'win32'

/** What makes a file this file. Opened later, it is only accepted when all four still agree. */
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

// realpath keeps /System/Volumes/Data/... as spelled, getcwd reports the firmlinked path.
const DATA_VOLUME = '/System/Volumes/Data'
const withoutDataVolume = (directory: string): string => (directory.startsWith(`${DATA_VOLUME}/`) ? directory.slice(DATA_VOLUME.length) : directory)

export const isSameDirectory = (cwd: string, directory: string, platform: string = process.platform): boolean =>
  platform === 'darwin' ? withoutDataVolume(cwd) === withoutDataVolume(directory) : cwd === directory

function provenOnWindows(directory: string): { dev: number; ino: number } {
  const found = fs.lstatSync(directory)
  if (!found.isDirectory() || fs.realpathSync.native(directory) !== directory) throw new DirectoryChanged(directory)
  return found
}

function insideOnWindows<T>(directory: string, action: (at: (name: string) => string) => T): T {
  const before = provenOnWindows(directory)
  const result = action((name) => (name === '.' ? directory : path.join(directory, name)))
  const after = provenOnWindows(directory)
  if (after.dev !== before.dev || after.ino !== before.ino) throw new DirectoryChanged(directory)
  return result
}

/**
 * Runs `action` in `directory`, a real path, and refuses when the path no longer leads to it.
 * `action` is synchronous and reaches entries through `at`.
 */
export function inDirectory<T>(directory: string, action: (at: (name: string) => string) => T): T {
  if (onWindows()) return insideOnWindows(directory, action)
  const previous = whereItStands()
  process.chdir(directory)
  try {
    if (!isSameDirectory(process.cwd(), directory)) throw new DirectoryChanged(directory)
    return action((name) => (name === '.' ? '.' : `./${name}`))
  } finally {
    process.chdir(previous)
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

/** The entry at a real path, described from inside its directory. */
export function statInPlace(real: string): fs.Stats {
  const name = path.basename(real)
  if (name === '') return fs.lstatSync(real)
  return inDirectory(path.dirname(real), (at) => fs.lstatSync(at(name)))
}

// Never through a link, and never waiting on a pipe put in a file's place.
const READ_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)

/** Opens a file whose identity was read from inside its directory: whatever the path leads to now, it is that file or nothing. */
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

/** Creates `name` in `directory` with the content of `from`. Fails with EEXIST rather than touch what is there, and leaves nothing half written. */
export function createInDirectory(directory: string, name: string, from: string): fs.Stats {
  const source = fs.openSync(from, 'r')
  try {
    return inDirectory(directory, (at) => {
      const target = fs.openSync(at(name), 'wx', 0o666)
      try {
        copyInto(target, source)
        fs.fsyncSync(target)
        return fs.fstatSync(target)
      } catch (error) {
        fs.rmSync(at(name), { force: true })
        throw error
      } finally {
        fs.closeSync(target)
      }
    })
  } finally {
    fs.closeSync(source)
  }
}
