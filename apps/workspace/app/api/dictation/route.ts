import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { apiRoute, parseFormData } from '@/lib/api/handler'
import { transcribeDictation } from '@/lib/dictation/service'
import {
  MAX_DICTATION_CONTEXT_CHARS,
  MAX_DICTATION_DURATION_MS,
  MAX_DICTATION_PARTS,
  MAX_DICTATION_PREVIOUS_CHARS,
} from '@/lib/dictation/contract'
import { DICTATION_LIMIT } from '@/lib/limits'

const fieldsSchema = z.object({
  durationMs: z.coerce.number().int().min(0).max(MAX_DICTATION_DURATION_MS).nullable(),
  locale: z
    .string()
    .max(16)
    .regex(/^[A-Za-z-]+$/)
    .nullable(),
  context: z.string().max(MAX_DICTATION_CONTEXT_CHARS).nullable(),
  part: z.coerce.number().int().min(0).max(MAX_DICTATION_PARTS).nullable(),
  previous: z.string().max(MAX_DICTATION_PREVIOUS_CHARS).nullable(),
  polish: z.enum(['true', 'false']).nullable(),
})

export const POST = apiRoute(
  async ({ session, request }) => {
    const form = await parseFormData(request)
    const audio = form.get('audio')
    if (!(audio instanceof Blob)) throw new BadRequestError('A recording is required.')
    const fields = fieldsSchema.safeParse({
      durationMs: form.get('durationMs'),
      locale: form.get('locale'),
      context: form.get('context'),
      part: form.get('part'),
      previous: form.get('previous'),
      polish: form.get('polish'),
    })
    if (!fields.success) throw new BadRequestError('Invalid dictation fields.')
    const { polish, ...rest } = fields.data
    return transcribeDictation(session, { audio, ...rest, polish: polish !== 'false' })
  },
  {
    authz: {
      sessionOnly: true,
      why: 'transcribes the caller’s own recording and returns it to them; it reads and writes no organization data',
    },
    limits: { rule: DICTATION_LIMIT },
  },
)
