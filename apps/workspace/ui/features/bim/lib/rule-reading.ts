import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'

type Verdict = BimRuleResultWithConfirmation['failures'][number]

const JOINT = ' — '

const capitalized = (text: string): string => text.charAt(0).toLocaleUpperCase() + text.slice(1)

/** A rule's title is its subject and what is required of it; a list reads better by the requirement. */
export function ruleName(title: string): { subject: string; requirement: string } {
  const at = title.indexOf(JOINT)
  if (at < 0) return { subject: title, requirement: title }
  const requirement = title.slice(at + JOINT.length)
  return { subject: title.slice(0, at), requirement: capitalized(requirement) }
}

/** The parts of a reading are joined by a dash where they are told in one line; to be read they are sentences. */
export const sentences = (reading: string): string =>
  reading
    .split(JOINT)
    .map((part) => capitalized(part).replace(/[^.!?]$/, '$&.'))
    .join(' ')

/** The same sentence once under every element it is true of; a measured element needs none, its value stands beside it. */
export function byReading(verdicts: readonly Verdict[]): Array<{ reading: string | null; members: Verdict[] }> {
  const groups = new Map<string | null, Verdict[]>()
  for (const verdict of verdicts) {
    const reading = verdict.measured ? null : sentences(verdict.reading)
    groups.set(reading, [...(groups.get(reading) ?? []), verdict])
  }
  return [...groups].map(([reading, members]) => ({ reading, members }))
}
