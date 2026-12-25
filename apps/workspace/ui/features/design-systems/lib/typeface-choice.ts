import type { DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { TYPEFACES, bundledFontFiles, typefaceOf } from '@/shared/typefaces'

const LETTER_SLOTS = ['heading', 'body'] as const

const faceOf = (design: DesignJson, slot: string): FaceSlot => (design.type as Record<string, FaceSlot>)[slot]

/** How the look's lettering is called: one family, or the pair it sets titles and text in. */
export const letteringOf = (design: DesignJson): string =>
  [...new Set(LETTER_SLOTS.map((slot) => faceOf(design, slot).family))].join(' / ')

/** What a person can pick: what the draft and the saved look are set in, and the families that come with the product. */
export const letteringsFor = (design: DesignJson, saved: DesignJson): string[] => [
  ...new Set([
    letteringOf(design),
    letteringOf(saved),
    ...LETTER_SLOTS.map((slot) => faceOf(saved, slot).family),
    ...TYPEFACES.map(({ family }) => family),
  ]),
]

function heldFace(saved: DesignJson, slot: string, family: string): FaceSlot | undefined {
  return [slot, ...LETTER_SLOTS].map((each) => faceOf(saved, each)).find((face) => face.family === family)
}

/** Titles and text in the lettering picked, with the files the look holds of it or gets when it is saved. */
export function chooseTypeface(design: DesignJson, lettering: string, saved: DesignJson): void {
  for (const slot of LETTER_SLOTS) {
    const face = faceOf(design, slot)
    const held = lettering === letteringOf(saved) ? faceOf(saved, slot) : heldFace(saved, slot, lettering)
    const bundled = typefaceOf(lettering)
    if (held) Object.assign(face, structuredClone(held), { usage: face.usage })
    else if (bundled)
      Object.assign(face, {
        family: bundled.family,
        files: bundledFontFiles(bundled),
        weight: slot === 'heading' ? bundled.headingWeight : 400,
        officeFallback: bundled.officeFallback,
      })
  }
}
