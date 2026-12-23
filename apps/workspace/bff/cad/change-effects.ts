import type { CadChangeRow } from './wire'

const HOSTS: ReadonlySet<string | null> = new Set(['Wall', 'CurtainWall', 'Slab', 'Roof', 'Shell'])
const OPENINGS: ReadonlySet<string | null> = new Set(['Window', 'Door', 'Opening', 'Skylight'])
const NOTES: ReadonlySet<string | null> = new Set(['Label', 'Dimension'])

export const onlyNotesAreNew = (rows: readonly CadChangeRow[]): boolean => rows.every(({ action, type }) => action !== 'create' || NOTES.has(type))

export interface AlsoChanged {
  /** Openings in a changed wall, slab or roof, and notes at an element: they go where it goes. */
  followed: CadChangeRow[]
  moreOfTheChangedElements: CadChangeRow[]
  unexpected: CadChangeRow[]
}

export function sortAlsoChanged(changes: readonly CadChangeRow[], alsoChanged: readonly CadChangeRow[]): AlsoChanged {
  const hosted = changes.some(({ type }) => HOSTS.has(type))
  const follows = ({ type, action }: CadChangeRow): boolean =>
    (action === 'modify' || action === 'set') && (NOTES.has(type) || (hosted && OPENINGS.has(type)))
  const changed = new Set(changes.flatMap(({ guid }) => guid ?? []))
  const isOwn = ({ guid, field }: CadChangeRow): boolean => field !== null && guid !== null && changed.has(guid)
  const others = alsoChanged.filter((row) => !isOwn(row))
  return {
    followed: others.filter(follows),
    moreOfTheChangedElements: alsoChanged.filter(isOwn),
    unexpected: others.filter((row) => !follows(row)),
  }
}
