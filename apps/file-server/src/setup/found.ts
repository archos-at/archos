import { opendir } from 'node:fs/promises'
import { join } from 'node:path'
import type { SharedFolder } from '../config/config.ts'
import { byName, type Hides, hider, isSystemFile, isSystemFolder } from '../folders/names.ts'

export interface Found {
  name: string
  files: number
  folders: string[]
  /** Folders the program was not allowed to open. */
  closed: number
  /** It took too long: there are more files than were counted. */
  cutShort: boolean
}

export interface Count {
  shared: Found[]
  done: boolean
}

const AT_ONCE = 16
const LONGEST_MS = 120_000
const NAMES_SHOWN = 5

/** Counts in the background; `count` can be looked at while it grows. */
export function countFiles(shared: readonly SharedFolder[], hidden: readonly string[], signal: AbortSignal, longestMs = LONGEST_MS): Count {
  const count: Count = { shared: shared.map(({ name }) => ({ name, files: 0, folders: [], closed: 0, cutShort: false })), done: false }
  const until = AbortSignal.any([signal, AbortSignal.timeout(longestMs)])
  void Promise.all(shared.map((folder, index) => walk(folder.path, count.shared[index]!, hider(hidden), until))).then(() => (count.done = true))
  return count
}

async function walk(root: string, found: Found, hides: Hides, signal: AbortSignal): Promise<void> {
  const open = [root]
  let working = 0
  await new Promise<void>((resolve) => {
    const next = (): void => {
      if (signal.aborted || (open.length === 0 && working === 0)) return resolve()
      while (working < AT_ONCE && open.length > 0) {
        const path = open.pop()!
        working += 1
        void look(path, path === root, open, found, hides, signal).finally(() => {
          working -= 1
          next()
        })
      }
    }
    const cut = (): void => {
      found.cutShort = open.length > 0 || working > 0
      resolve()
    }
    signal.addEventListener('abort', cut, { once: true })
    next()
  })
}

async function look(path: string, top: boolean, open: string[], found: Found, hides: Hides, signal: AbortSignal): Promise<void> {
  const names: string[] = []
  try {
    for await (const entry of await opendir(path)) {
      if (signal.aborted) return
      if (entry.isDirectory() && !isSystemFolder(entry.name) && !hides(entry.name)) {
        open.push(join(path, entry.name))
        names.push(entry.name)
      } else if (entry.isFile() && !isSystemFile(entry.name)) found.files += 1
    }
  } catch {
    found.closed += 1
  }
  if (top) found.folders = names.sort(byName).slice(0, NAMES_SHOWN)
}
