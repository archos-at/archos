import { stat } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { byName } from '../folders/names.ts'
import { foldersIn, type Place } from './disks.ts'

export interface Inside {
  folders: number
  latest: string | null
  /** Its folders carry numbers or years, the way offices name projects. */
  projects: boolean
}

const PATIENCE_MS = 1_500
const DAY_MS = 86_400_000
const FEWEST_PROJECTS = 3
const NUMBERED = /^\D{0,3}\d{2,}/

/** Null when it cannot be opened, or does not answer while somebody waits for the page. */
export const lookInside = (path: string, patienceMs = PATIENCE_MS): Promise<Inside | null> =>
  Promise.race([look(path).catch(() => null), sleep(patienceMs, null, { ref: false })])

async function look(path: string): Promise<Inside> {
  const { folders, more } = await foldersIn(path)
  const numbered = folders.filter(({ name }) => NUMBERED.test(name)).length
  return { folders: folders.length + more, latest: await latestOf(folders), projects: folders.length >= FEWEST_PROJECTS && numbered * 2 > folders.length }
}

/** Folders of one day are equal, as after a move to a new disk: then the highest number is the latest. */
async function latestOf(folders: readonly Place[]): Promise<string | null> {
  const dated = await Promise.all(folders.map(async ({ name, path }) => ({ name, day: Math.floor(((await stat(path).catch(() => null))?.mtimeMs ?? 0) / DAY_MS) })))
  return dated.sort((one, other) => other.day - one.day || byName(other.name, one.name))[0]?.name ?? null
}
