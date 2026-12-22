import type { CadChangeRow } from './wire'

export const replacesFormula = (row: CadChangeRow): boolean =>
  row.beforeStatus ? row.beforeStatus === 'calculated' && row.afterStatus === 'own' : row.beforeCalculated === true

const HOSTS: ReadonlySet<string | null> = new Set(['Wall', 'CurtainWall', 'Slab', 'Roof', 'Shell'])
const OPENINGS: ReadonlySet<string | null> = new Set(['Window', 'Door', 'Opening', 'Skylight'])
const NOTES: ReadonlySet<string | null> = new Set(['Label', 'Dimension'])

export interface AlsoChanged {
  /** Openings in a changed wall, slab or roof, and notes at an element: they go where it goes. */
  followed: CadChangeRow[]
  unexpected: CadChangeRow[]
}

export function sortAlsoChanged(changes: readonly CadChangeRow[], alsoChanged: readonly CadChangeRow[]): AlsoChanged {
  const hosted = changes.some(({ type }) => HOSTS.has(type))
  const follows = ({ type, action }: CadChangeRow): boolean =>
    (action === 'modify' || action === 'set') && (NOTES.has(type) || (hosted && OPENINGS.has(type)))
  return { followed: alsoChanged.filter(follows), unexpected: alsoChanged.filter((row) => !follows(row)) }
}
