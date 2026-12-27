import type { DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { LANGUAGE_AXES, languageOf } from '@/shared/document-design/compiler/language.mjs'

const headingOf = (design: DesignJson): FaceSlot => (design.type as Record<string, FaceSlot>).heading

export const uprightWeights = (face: FaceSlot): number[] =>
  Object.keys(face.files ?? {}).filter((key) => /^\d+$/.test(key)).map(Number).sort((a, b) => a - b)

const isHeaviest = (face: FaceSlot): boolean => uprightWeights(face).every((weight) => weight <= face.weight)

/** The choices this look has: how heavy a title is can only be chosen where its typeface has two weights. */
export const axesOf = (design: DesignJson): string[] =>
  LANGUAGE_AXES.filter((axis) => axis !== 'titles' || uprightWeights(headingOf(design)).length > 1)

export function choiceOf(design: DesignJson, axis: string): string {
  const heading = headingOf(design)
  return axis === 'titles' && isHeaviest(heading) && uprightWeights(heading).length > 1 ? 'strong' : languageOf(design)[axis]
}

/** The look with one choice made; a quiet title in the heaviest weight takes the next lighter one, or nothing would change. */
export function withChoice(design: DesignJson, axis: string, option: string): DesignJson {
  const next = structuredClone(design)
  next.language = { ...languageOf(design), [axis]: option }
  const heading = headingOf(next)
  if (axis === 'titles' && option === 'quiet' && isHeaviest(heading)) heading.weight = uprightWeights(heading).at(-2) ?? heading.weight
  return next
}

/** Back at the saved choice the titles take the saved weight again, so trying the other one out leaves nothing behind. */
export function withSavedWeight(design: DesignJson, saved: DesignJson): DesignJson {
  const [now, was] = [headingOf(design), headingOf(saved)]
  const back = languageOf(design).titles === 'strong' && languageOf(saved).titles === 'strong' && now.family === was.family
  if (back) now.weight = was.weight
  return design
}
