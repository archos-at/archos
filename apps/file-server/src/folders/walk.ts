import { type Dirent, lstatSync, type Stats } from 'node:fs'
import path from 'node:path'
import { setImmediate as turn } from 'node:timers/promises'
import { type Identity, identityOf, inDirectory, readDirectoryInPlace, statInPlace } from './anchored.ts'
import { byName, type Hides, isSystemFile, isSystemFolder } from './names.ts'
import { isRepresentablePath } from './path-rules.ts'
import { joinShown, linkTarget, type OpenFolder } from './resolve.ts'

export interface WalkedFile {
  real: string
  shown: string
  name: string
  level: number
  stats: Identity | null
}

export interface WalkedFolder extends WalkedFile {
  linked: boolean
}

export interface Walk {
  folder: Pick<OpenFolder, 'real' | 'hides'>
  start: string
  shown: string
  depth: number
  stats: boolean
  onFile?: (file: WalkedFile) => void
  onFolder?: (folder: WalkedFolder) => boolean | void
  onUnopened: (shown: string, level: number, real: string) => void
  beat: () => void
}

interface Listed {
  name: string
  kind: 'file' | 'folder' | 'link'
  stats: Identity | null
}

const TURN_EVERY_MS = 40
/** A single folder can hold more files than can be described before the one who waits takes the disk for dead. */
const BEAT_EVERY_FILES = 500

function kindOf(entry: Dirent | Stats): Listed['kind'] | null {
  return entry.isDirectory() ? 'folder' : entry.isFile() ? 'file' : entry.isSymbolicLink() ? 'link' : null
}

/** What is in a folder, read from inside it. Links are told apart even where the file system hides them. */
function contentOf(directory: string, { hides, withStats, beat }: { hides: Hides; withStats: boolean; beat: () => void }): { listed: Listed[]; unreadable: string[] } {
  return inDirectory(directory, (at) => {
    const listed: Listed[] = []
    const unreadable: string[] = []
    for (const entry of readDirectoryInPlace(at)) {
      const { name } = entry
      if (hides(name)) continue
      let kind = kindOf(entry)
      const untyped = kind === null && !entry.isFIFO() && !entry.isSocket() && !entry.isBlockDevice() && !entry.isCharacterDevice()
      if (kind === null && !untyped) continue
      if (kind === 'folder' ? isSystemFolder(name) : isSystemFile(name) || (kind === 'link' && isSystemFolder(name))) continue
      if (!isRepresentablePath(name)) {
        unreadable.push(name)
        continue
      }
      let stats: Identity | null = null
      if (kind !== 'link' && (withStats || untyped)) {
        const found = lstat(at(name))
        if (!found) continue
        kind = kindOf(found)
        if (kind === null) continue
        stats = identityOf(found)
        if (listed.length % BEAT_EVERY_FILES === BEAT_EVERY_FILES - 1) beat()
      }
      listed.push({ name, kind: kind as Listed['kind'], stats })
    }
    return { listed, unreadable }
  })
}

function lstat(at: string): Stats | null {
  try {
    return lstatSync(at)
  } catch {
    return null
  }
}

/** Everything below `start`, folder by folder in the order of names. Never through a link to a folder: what it leads to is met where it lies. */
export async function walk(options: Walk): Promise<void> {
  let turned = performance.now()
  const rest = async (): Promise<void> => {
    options.beat()
    if (performance.now() - turned < TURN_EVERY_MS) return
    await turn()
    turned = performance.now()
  }

  const enter = async (directory: string, shown: string, level: number): Promise<void> => {
    await rest()
    let content: ReturnType<typeof contentOf>
    try {
      content = contentOf(directory, { hides: options.folder.hides, withStats: options.stats, beat: options.beat })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === undefined) throw error
      options.onUnopened(shown, level, directory)
      return
    }
    for (const name of content.unreadable) options.onUnopened(joinShown(shown, name), level, path.join(directory, name))
    const folders: Listed[] = []
    const files: Listed[] = []
    for (const entry of content.listed) (entry.kind === 'folder' ? folders : files).push(entry)
    for (const { name, stats } of folders.sort((one, other) => byName(one.name, other.name))) {
      const below = { real: path.join(directory, name), shown: joinShown(shown, name), name, level, stats, linked: false }
      if (options.onFolder?.(below) !== false && level < options.depth) await enter(below.real, below.shown, level + 1)
    }
    for (const { name, kind, stats } of files.sort((one, other) => byName(one.name, other.name))) {
      const found = { real: path.join(directory, name), shown: joinShown(shown, name), name, level, stats }
      if (kind === 'file') options.onFile?.(found)
      else followed(found)
    }
  }

  const followed = (link: WalkedFile): void => {
    let real: string | null
    let stats: Stats
    try {
      real = linkTarget(link.real, options.folder)
      if (real === null) {
        options.onUnopened(link.shown, link.level, link.real)
        return
      }
      stats = statInPlace(real)
    } catch {
      return
    }
    if (stats.isFile()) options.onFile?.({ ...link, real, stats: identityOf(stats) })
    else if (stats.isDirectory()) options.onFolder?.({ ...link, real, stats: identityOf(stats), linked: true })
  }

  await enter(options.start, options.shown, 1)
}
