import { basename } from 'node:path'
import type { SharedFolder } from '../config/config.ts'
import { mayMean } from '../folders/near-names.ts'
import { spellingKey } from '../folders/names.ts'
import { type NamesBelow, namesBelow, together } from '../setup/repeated-names.ts'
import { count, words } from './shell.ts'

const NAMED = 2
const LOOKING_MS = 6_000

/** The names below all shared folders, looked for no longer than somebody waits. */
export async function namesIn(folders: readonly SharedFolder[]): Promise<NamesBelow[]> {
  const all = folders.map(({ path }) => namesBelow(path, new AbortController().signal, LOOKING_MS))
  await Promise.all(all.map(({ looked }) => looked))
  return all
}

const placesOf = (name: string, all: readonly NamesBelow[]): string[] => all.flatMap(({ named }) => [...(named.get(spellingKey(name))?.projects ?? [])]).map((path) => basename(path))

/** The one folder by its name, more of them as a number. */
export function whereabouts(name: string, all: readonly NamesBelow[]): string {
  const places = placesOf(name, all)
  return places.length === 1 ? words.inFolder(places[0]!) : words.inFolders(count(places.length))
}

export interface Proof {
  said: string
  /** Names that do lie there and may have been meant, when no folder has this one. */
  near: string[]
}

/** Where a hidden name lies on the disk, so that a slip of the pen is seen before anybody relies on it. */
export async function proofOf(name: string, folders: readonly SharedFolder[]): Promise<Proof> {
  if (folders.length === 0) return { said: words.hiddenBeforeFolders(name), near: [] }
  const all = await namesIn(folders)
  const places = placesOf(name, all)
  if (places.length > 0) return { said: words.hiddenFound(name, count(places.length), places.slice(0, NAMED), places.length > NAMED), near: [] }
  const near = together(all).filter((other) => mayMean(name, other.name)).slice(0, NAMED)
  const complete = all.every(({ state }) => state === 'complete')
  return { said: words.hiddenNotFound(name, near.map((other) => `${other.name} (${whereabouts(other.name, all)})`), complete), near: near.map((other) => other.name) }
}
