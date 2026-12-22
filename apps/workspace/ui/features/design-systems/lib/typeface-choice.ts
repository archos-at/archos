import type { DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { TYPEFACES, typefaceOf } from '@/shared/typefaces'

const LETTER_SLOTS = ['heading', 'body'] as const

const faceOf = (design: DesignJson, slot: string): FaceSlot => (design.type as Record<string, FaceSlot>)[slot]

/** The families a person can pick: the ones that come with the product, and what the look already sets. */
export const familiesFor = (design: DesignJson): string[] => [
  ...new Set([...LETTER_SLOTS.map((slot) => faceOf(design, slot).family), ...TYPEFACES.map(({ family }) => family)]),
]

/** Titles and text in one family; the server puts its files and licence in when the look is saved. */
export function chooseTypeface(design: DesignJson, family: string): void {
  for (const slot of LETTER_SLOTS) {
    const face = faceOf(design, slot)
    face.family = family
    const bundled = typefaceOf(family)
    if (bundled) face.weight = slot === 'heading' ? bundled.headingWeight : 400
  }
}
