import type { DesignJson } from '@/adapters/api/design-systems-client'
import { contrastProblems } from '@/shared/document-design/compiler/checks.mjs'
import { shapeProblems } from '@/shared/document-design/compiler/slots.mjs'

/** What a save refused, and the look it refused. */
export interface Refusal {
  readonly problems: readonly string[]
  readonly design: DesignJson
}

const slotOf = (problem: string): string => problem.split(' ', 1)[0]

/** What the compiler says of the values themselves, asked while they are edited; a colour is named once, by its worst ground. */
export function openProblems(design: DesignJson): string[] {
  const contrast = contrastProblems(design) as string[]
  const slots = contrast.map(slotOf)
  return [...(shapeProblems(design) as string[]), ...contrast.filter((_, at) => slots.indexOf(slots[at]) === at)]
}

const valueAt = (design: DesignJson, anchor: string): unknown =>
  anchor.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], design)

const isOpenProblem = (problem: string): boolean => /; text needs [\d.]+:1$| is not a six-digit hex colour$/.test(problem)

/** What of a refusal still stands: a slot changed since then answers for itself again at the next save. */
export function standingProblems({ problems, design }: Refusal, now: DesignJson, anchorOf: (problem: string) => string): string[] {
  return problems.filter((problem) => {
    if (isOpenProblem(problem)) return false
    const anchor = anchorOf(problem)
    const [before, after] = [design, now].map((look) => JSON.stringify(valueAt(look, anchor) ?? look))
    return before === after
  })
}
