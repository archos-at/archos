import { z } from 'zod'

/** As many elements as a preview can hold rows. */
const ELEMENTS_AT_MOST = 500

export const cadCautionSchema = z.object({
  text: z.string().trim().min(1).max(160),
  elements: z.array(z.guid()).min(1).max(ELEMENTS_AT_MOST).describe('The elements of the change the caution is about.'),
})
export type CadCaution = z.infer<typeof cadCautionSchema>

export const cautionOf = (one: string | CadCaution): CadCaution => (typeof one === 'string' ? { text: one, elements: [] } : one)
