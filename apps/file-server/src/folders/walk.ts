import { type Dirent, lstatSync, type Stats } from 'node:fs'
import path from 'node:path'
import { setImmediate as turn } from 'node:timers/promises'
import { inDirectory, readDirectoryInPlace, statInPlace } from './anchored.ts'
import { byName, isSystemFile, isSystemFolder } from './names.ts'
import { isRepresentablePath } from './path-rules.ts'
import { joinShown, linkTarget } from './resolve.ts'

export interface WalkedFile {
  /** Where the content lies, every link resolved. */
  real: string
  shown: string
  name: string
  level: number
  stats: Stats | null
}

export interface WalkedFolder extends WalkedFile {
  /** A link: what lies behind it is met where it really is. */
  linked: boolean
}

export interface Walk {
  folder: string
  start: string
  shown: string
  /** 1 is the start's own content. */
  depth: number
  /** Whether size and date are read on the way: one more question to the disk for every file. */
  stats: boolean
  onFile?: (file: WalkedFile) => void
  /** Answers whether to go into it. */
  onFolder?: (folder: WalkedFolder) => boolean | void
  onUnopened: (shown: string, level: number, real: string) => void
  /** Told between folders that the walk is alive. */
  beat: () => void
}

interface Listed {
  name: string
  kind: 'file' | 'folder' | 'link'
  stats: Stats | null
}

const TURN_EVERY_MS = 40

function kindOf(entry: Dirent | Stats): Listed['kind'] | null {
  return entry.isDirectory() ? 'folder' : entry.isFile() ? 'file' : entry.isSymbolicLink() ? 'link' : null
}

/** What is in a folder, read from inside it. Links are told apart even where the file system hides them. */
function contentOf(directory: string, withStats: boolean): { listed: Listed[]; unreadable: string[] } {
  return inDirectory(directory, (at) => {
    const listed: Listed[] = []
    const unreadable: string[] = []
    for (const entry of readDirectoryInPlace(at)) {
      const { name } = entry
      let kind = kindOf(entry)
      const untyped = kind === null && !entry.isFIFO() && !entry.isSocket() && !entry.isBlockDevice() && !entry.isCharacterDevice()
      if (kind === null && !untyped) continue
      if (kind === 'folder' ? isSystemFolder(name) : isSystemFile(name) || (kind === 'link' && isSystemFolder(name))) continue
      if (!isRepresentablePath(name)) {
        unreadable.push(name)
        continue
      }
      let stats: Stats | null = null
      if (kind !== 'link' && (withStats || untyped)) {
        stats = lstat(at(name))
        if (!stats) continue
        kind = kindOf(stats)
        if (kind === null) continue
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
      content = contentOf(directory, options.stats)
    } catch {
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
    if (stats.isFile()) options.onFile?.({ ...link, real, stats })
    else if (stats.isDirectory()) options.onFolder?.({ ...link, real, stats, linked: true })
  }

  await enter(options.start, options.shown, 1)
}
