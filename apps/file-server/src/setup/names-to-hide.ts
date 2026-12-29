import type { SharedFolder } from '../config/config.ts'
import { nameOf } from '../config/config.ts'
import { hider } from '../folders/names.ts'
import { soundsPrivate } from './private-names.ts'
import type { RepeatedName } from './repeated-names.ts'
import type { NamesToHide } from './views.ts'

export interface Choice {
  /** Null while nobody has chosen: then the names that sound private are ticked. */
  hidden: readonly string[] | null
  folders: readonly SharedFolder[]
  complete: boolean
}

export function namesToHide(found: readonly RepeatedName[], { hidden, folders, complete }: Choice): NamesToHide {
  const chosen = hider(hidden ?? [])
  const shared = hider(folders.flatMap(({ name, path }) => [name, nameOf(path)]))
  const names = found.filter(({ name }) => !shared(name)).map(({ name, projects }) => ({ name, count: projects, private: soundsPrivate(name), ticked: hidden ? chosen(name) : soundsPrivate(name) }))
  const known = hider(names.map(({ name }) => name))
  const typed = (hidden ?? []).filter((name) => !known(name)).map((name) => ({ name, count: 0, ticked: true }))
  return {
    first: [...names.filter((one) => one.private || one.ticked), ...typed],
    others: names.filter((one) => !one.private && !one.ticked && one.count > 1),
    complete,
  }
}

export const chosenNames = ({ first }: NamesToHide): string[] => first.filter(({ ticked }) => ticked).map(({ name }) => name)
