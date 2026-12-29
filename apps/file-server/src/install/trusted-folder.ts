import { lstatSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { dataFolder, thisMachine } from '../config/data-folder.ts'
import { Problem } from '../config/problem.ts'
import { serviceUser } from './linux.ts'
import { isClosedOnWindows } from './windows.ts'

const ROOT = 0
const OTHERS_WRITE = 0o022
const EVERYBODY_WRITES = 0o002
const STICKY = 0o1000

/** The first place on the way to a folder where somebody besides `owners` could have put something in or something else in its place. */
export function openPlace(folder: string, owners: readonly number[]): string | null {
  const wanted = resolve(folder)
  for (let place = wanted; ; place = dirname(place)) {
    const found = lstatSync(place, { throwIfNoEntry: false })
    if (found) {
      const { mode, uid } = found
      const swappable = !found.isSymbolicLink() && (mode & EVERYBODY_WRITES) !== 0 && (mode & STICKY) === 0
      const prepared = place === wanted && (!found.isDirectory() || (mode & OTHERS_WRITE) !== 0)
      if (!owners.includes(uid) || swappable || prepared) return place
    }
    if (place === dirname(place)) return null
  }
}

async function openPlaceHere(folder: string): Promise<string | null> {
  if (process.platform === 'win32') {
    const found = lstatSync(folder, { throwIfNoEntry: false })
    return !found || (found.isDirectory() && (await isClosedOnWindows(folder))) ? null : folder
  }
  const service = await serviceUser().catch(() => null)
  return openPlace(folder, service ? [ROOT, service.uid] : [ROOT])
}

/** Before the program was installed, anybody could have made this folder and left a connection of their own in it: an administrator's command asks whose it is before anything else. */
export async function trustedDataFolder(folder = dataFolder()): Promise<string> {
  const open = thisMachine().administrator ? await openPlaceHere(folder) : null
  if (open !== null) throw new Problem('data_folder_open', { path: open })
  return folder
}
