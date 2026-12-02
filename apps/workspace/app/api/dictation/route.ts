import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { apiRoute, parseFormData } from '@/lib/api/handler'
import { transcribeDictation } from '@/lib/dictation/service'
import { MAX_DICTATION_DURATION_MS } from '@/lib/dictation/contract'
import { DICTATION_LIMIT } from '@/lib/limits'

const fieldsSchema = z.object({
  durationMs: z.coerce.number().int().min(0).max(MAX_DICTATION_DURATION_MS).nullable(),
  locale: z
    .string()
    .max(16)
    .regex(/^[A-Za-z-]+$/)
    .nullable(),
})

export const POST = apiRoute(
  async ({ session, request }) => {
    const form = await parseFormData(request)
    const audio = form.get('audio')
    if (!(audio instanceof Blob)) throw new BadRequestError('A recording is required.')
    const fields = fieldsSchema.safeParse({ durationMs: form.get('durationMs'), locale: form.get('locale') })
    if (!fields.success) throw new BadRequestError('Invalid dictation fields.')
    return transcribeDictation(session, { audio, ...fields.data })
  },
  {
    authz: {
      sessionOnly: true,
      why: 'transcribes the caller’s own recording and returns it to them; it reads and writes no organization data',
    },
    limits: { rule: DICTATION_LIMIT },
  },
)
