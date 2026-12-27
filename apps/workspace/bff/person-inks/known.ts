import { personInkRule } from './variables'
import type { PersonInks } from './wire'

type Entries = Iterable<readonly [string, number | null | undefined]> | Readonly<PersonInks>

const known = new Map<string, number>()
let sheet: HTMLStyleElement | null = null

const pairsOf = (entries: Entries): Iterable<readonly [string, number | null | undefined]> =>
  Symbol.iterator in entries ? (entries as Iterable<readonly [string, number | null | undefined]>) : Object.entries(entries)

/** The browser's one store of inks, as each person's variables on `:root`; the server, serving every office, keeps none. */
export function rememberInks(entries: Entries | null | undefined): void {
  if (!entries || typeof document === 'undefined') return
  let learned = false
  for (const [personId, ink] of pairsOf(entries)) {
    const id = personId.trim()
    if (!id || ink === null || ink === undefined || known.get(id) === ink) continue
    known.set(id, ink)
    learned = true
  }
  if (!learned) return
  sheet ??= document.head.appendChild(Object.assign(document.createElement('style'), { id: 'person-inks' }))
  sheet.textContent = personInkRule(known)
}

export const knownInk = (personId: string): number | null => known.get(personId.trim()) ?? null

export function forgetInksForTests(): void {
  known.clear()
  sheet?.remove()
  sheet = null
}
