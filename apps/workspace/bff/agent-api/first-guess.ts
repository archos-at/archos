import { corrected, judged } from './call-repair'
import type { Flat } from './flat-call'
import { nearChoice } from './input-coerce'
import { foldedName } from './near-name'
import { type DoorOperation, annotationsOf, isMerged } from './operation'
import { SHELF_WORD } from './shelf-word'
import type { ShownValue } from './variants'

const namesAThing = (name: string): boolean => /(^id$|Id$|_id$)/.test(name) || name === 'document' || name === SHELF_WORD

const renamedFrom = (from: string, to: string): boolean => foldedName(from) === foldedName(to) || (namesAThing(from) && namesAThing(to))

function sameWord(before: unknown, after: unknown): boolean {
  return typeof before === 'string' && typeof after === 'string' && nearChoice(before, [after]) === after
}

const unchanged = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function oneReading(op: DoorOperation, sent: Flat, meant: Flat): boolean {
  const word = isMerged(op) ? op.discriminator : undefined
  const added = new Map(Object.entries(meant).filter(([key]) => !Object.hasOwn(sent, key)))
  const kept = Object.entries(sent).every(([key, value]) => {
    if (Object.hasOwn(meant, key)) return unchanged(value, meant[key]) || key === word || sameWord(value, meant[key])
    const to = [...added].find(([name, held]) => renamedFrom(key, name) && unchanged(value, held))?.[0]
    return to !== undefined && added.delete(to)
  })
  return kept && [...added].every(([key, value]) => isMerged(op) && key === word && value === op.defaultValue)
}

/** A read that can only mean one other call runs as that call; anything else, and every write, is refused. */
export function readAsMeant(op: DoorOperation, sent: Flat, shows?: ShownValue): Flat {
  const first = judged(op, sent, shows)
  if ('faults' in first && first.faults.length === 0) return sent
  const { input } = corrected(op, sent, shows)
  if (!input || !oneReading(op, sent, input)) return sent
  const meant = judged(op, input, shows)
  return 'route' in meant && annotationsOf(meant.route).readOnlyHint ? input : sent
}
