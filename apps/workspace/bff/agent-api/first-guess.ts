import { corrected, judged } from './call-repair'
import { callText } from './call-text'
import type { Flat } from './flat-call'
import { foldedName } from './near-name'
import { type AgentOperation, type DoorOperation, annotationsOf, isMerged } from './operation'
import { SHELF_WORD } from './shelf-word'
import type { ShownValue } from './variants'

const spelled = (word: string): string => foldedName(word).replace(/s$/, '')

const kindOfName = (name: string): string | undefined => {
  if (name === SHELF_WORD) return 'project'
  return name === 'document' ? name : /^([a-z]+)(?:Id|_id)$/.exec(name)?.[1]
}

/** A bare `id` is what the route's own path says it is one of. */
const kindOnRoute = (route: AgentOperation, name: string): string | undefined =>
  name === 'id' ? /\/([a-z]+)s\/\[id\]/.exec(route.path)?.[1] : kindOfName(name)

/** A bare `id` is what the neighbouring operations call a document; nothing else goes without saying its kind. */
function sameRecord(route: AgentOperation, written: string, meant: string): boolean {
  if (spelled(written) === spelled(meant)) return true
  const kind = written === 'id' ? 'document' : kindOfName(written)
  return kind !== undefined && kind === kindOnRoute(route, meant)
}

const withoutCaseAndGaps = (value: string): string =>
  value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/(?<=[A-Za-z0-9])[\s_-]+(?=[A-Za-z0-9])/g, '_')
    .toLowerCase()

function sameValue(written: unknown, meant: unknown): boolean {
  if (JSON.stringify(written) === JSON.stringify(meant)) return true
  if (typeof written === 'boolean' || typeof written === 'number') return String(written) === meant
  if (typeof written === 'string' && typeof meant === 'string') return withoutCaseAndGaps(written) === withoutCaseAndGaps(meant)
  return false
}

function oneReading(op: DoorOperation, route: AgentOperation, sent: Flat, meant: Flat): boolean {
  const added = new Map(Object.entries(meant).filter(([key]) => !Object.hasOwn(sent, key)))
  const kept = Object.entries(sent).every(([key, value]) => {
    if (Object.hasOwn(meant, key)) return sameValue(value, meant[key])
    const to = [...added].find(([name, held]) => sameRecord(route, key, name) && JSON.stringify(value) === JSON.stringify(held))?.[0]
    return to !== undefined && added.delete(to)
  })
  return kept && [...added].every(([key, value]) => isMerged(op) && key === op.discriminator && value === op.defaultValue)
}

/** A read that can only mean one other call runs as that call; anything else, and every write, is refused. */
export function readAsMeant(op: DoorOperation, sent: Flat, shows?: ShownValue): Flat {
  const first = judged(op, sent, shows)
  if ('faults' in first && first.faults.length === 0) return sent
  const { input } = corrected(op, sent, shows)
  if (!input) return sent
  const meant = judged(op, input, shows)
  if (!('route' in meant) || !annotationsOf(meant.route).readOnlyHint) return sent
  return oneReading(op, meant.route, sent, input) ? input : sent
}

export function ranLine(name: string, input: Flat, secret: boolean): string {
  return secret ? `Ran: ${name}, corrected from what you sent.` : `Ran: ${callText({ name, input })} (corrected from what you sent)`
}
