import { opendir } from 'node:fs/promises'
import { join } from 'node:path'
import { byName, isSystemFolder, spellingKey } from '../folders/names.ts'

export interface RepeatedName {
  name: string
  projects: number
}

interface Named {
  name: string
  level: number
  projects: Set<string>
}

export interface NamesBelow {
  named: Map<string, Named>
  state: 'looking' | 'complete' | 'cut short'
  looked: Promise<void>
}

interface Folder {
  path: string
  project: string
}

const LEVELS = 3
const AT_ONCE = 16
const LONGEST_MS = 4_000

export function namesBelow(root: string, signal: AbortSignal, longestMs = LONGEST_MS): NamesBelow {
  const until = AbortSignal.any([signal, AbortSignal.timeout(longestMs)])
  const below: NamesBelow = { named: new Map(), state: 'looking', looked: Promise.resolve() }
  const cut = new Promise<'cut short'>((resolve) => until.addEventListener('abort', () => resolve('cut short'), { once: true }))
  below.looked = Promise.race([look(root, below.named, until), cut]).then((state) => void (below.state = state))
  return below
}

/** Projects lie in the shared folder itself or one level down, by year or client. Where they lie, the names one level below repeat; above, they do not. */
async function look(root: string, named: NamesBelow['named'], until: AbortSignal): Promise<'complete' | 'cut short'> {
  let folders: Folder[] = [{ path: root, project: root }]
  let projectsKnown = false
  for (let level = 1; level <= LEVELS; level += 1) {
    const found: Folder[] = []
    const names = new Set<string>()
    const waiting = folders.values()
    const lookInto = async (): Promise<void> => {
      for (const { path, project } of waiting) for (const name of await foldersOf(path, until)) {
        const key = spellingKey(name)
        names.add(key)
        const known = named.get(key) ?? { name, level, projects: new Set() }
        named.set(key, known)
        known.projects.add(project)
        found.push({ path: join(path, name), project })
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, lookInto))
    if (until.aborted) return 'cut short'
    projectsKnown ||= found.length >= names.size * 2
    folders = projectsKnown ? found : found.map(({ path }) => ({ path, project: path }))
  }
  return 'complete'
}

async function foldersOf(folder: string, until: AbortSignal): Promise<string[]> {
  const names: string[] = []
  if (until.aborted) return names
  try {
    for await (const entry of await opendir(folder)) {
      if (until.aborted) break
      if (entry.isDirectory() && !isSystemFolder(entry.name)) names.push(entry.name)
    }
  } catch {
    // What the setup may not open has no names to show.
  }
  return names
}

/** The names of all shared folders together, most frequent first, and between equals the one nearer to the project. */
export function together(all: readonly NamesBelow[]): RepeatedName[] {
  const named = new Map<string, { name: string; level: number; projects: number }>()
  for (const below of all) for (const [key, { name, level, projects }] of below.named) {
    const other = named.get(key)
    named.set(key, { name, level: Math.min(level, other?.level ?? level), projects: projects.size + (other?.projects ?? 0) })
  }
  return [...named.values()].sort((one, other) => other.projects - one.projects || one.level - other.level || byName(one.name, other.name)).map(({ name, projects }) => ({ name, projects }))
}
