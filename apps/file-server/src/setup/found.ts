import { opendir } from 'node:fs/promises'
import { join } from 'node:path'
import type { SharedFolder } from '../config/config.ts'

export interface Found {
  name: string
  files: number
  /** The first folders in it, to recognise it by. */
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
const NOT_WORK = /^(?:Thumbs\.db|desktop\.ini|\.DS_Store|~\$.*|\._.*)$/i
const SYSTEM_FOLDER = /^(?:[.$#@].*|System Volume Information|RECYCLER)$/i
const inOrder = new Intl.Collator('de', { numeric: true, sensitivity: 'base' }).compare

/** Counts in the background; `count` can be looked at while it grows. */
export function countFiles(shared: readonly SharedFolder[], signal: AbortSignal, longestMs = LONGEST_MS): Count {
  const count: Count = { shared: shared.map(({ name }) => ({ name, files: 0, folders: [], closed: 0, cutShort: false })), done: false }
  const until = AbortSignal.any([signal, AbortSignal.timeout(longestMs)])
  void Promise.all(shared.map((folder, index) => walk(folder.path, count.shared[index]!, until))).then(() => (count.done = true))
  return count
}

async function walk(root: string, found: Found, signal: AbortSignal): Promise<void> {
  const open = [root]
  let working = 0
  await new Promise<void>((resolve) => {
    const next = (): void => {
      if (signal.aborted || (open.length === 0 && working === 0)) return resolve()
      while (working < AT_ONCE && open.length > 0) {
        const path = open.pop()!
        working += 1
        void look(path, path === root, open, found, signal).finally(() => {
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

async function look(path: string, top: boolean, open: string[], found: Found, signal: AbortSignal): Promise<void> {
  const names: string[] = []
  try {
    for await (const entry of await opendir(path)) {
      if (signal.aborted) return
      if (entry.isDirectory() && !SYSTEM_FOLDER.test(entry.name)) {
        open.push(join(path, entry.name))
        names.push(entry.name)
      } else if (entry.isFile() && !NOT_WORK.test(entry.name)) found.files += 1
    }
  } catch {
    found.closed += 1
  }
  if (top) found.folders = names.sort(inOrder).slice(0, NAMES_SHOWN)
}
