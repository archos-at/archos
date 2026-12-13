import { z } from 'zod'

/** The eight inks by oklch hue, in the order an office hands them out (ADR-0211); their colours are tokens in `ui/styles/tokens.css`. */
export const PERSON_INK_HUES = [250, 352, 280, 320, 345, 215, 290, 265] as const

export const personInkSchema = z
  .number()
  .int()
  .min(0)
  .max(PERSON_INK_HUES.length - 1)

export const personInksSchema = z.record(z.string(), personInkSchema)
export type PersonInks = z.infer<typeof personInksSchema>
