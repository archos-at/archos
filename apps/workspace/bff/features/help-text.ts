/** The page of one feature. A step names a control as `[[namespace.path.of.its.copy]]`, so it reads what the control shows. */
export interface HelpText {
  readonly summary: string
  readonly when: readonly string[]
  readonly steps: readonly string[]
  /** A message that gets the same done in the chat, where the agent can do it. */
  readonly ask?: string
}

export interface UseCaseText {
  readonly summary: string
  readonly when: readonly string[]
}

export type StepPart = { readonly words: string } | { readonly control: string }

const CONTROL = /\[\[([\w.-]+)\]\]/g

export function stepParts(step: string): StepPart[] {
  const parts: StepPart[] = []
  let from = 0
  for (const match of step.matchAll(CONTROL)) {
    if (match.index > from) parts.push({ words: step.slice(from, match.index) })
    parts.push({ control: match[1]! })
    from = match.index + match[0].length
  }
  if (from < step.length) parts.push({ words: step.slice(from) })
  return parts
}

export const controlsOf = (text: HelpText): string[] =>
  text.steps.flatMap((step) => stepParts(step).flatMap((part) => ('control' in part ? [part.control] : [])))
