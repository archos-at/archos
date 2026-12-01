import { BadRequestError } from '@/lib/api/errors'
import { apiRoute, parseFormData, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { FEEDBACK_REPORT_LIMIT } from '@/lib/limits/catalog'
import {
  listOwnProductFeedbackThreads,
  readScreenshotUploads,
  submitProductFeedback,
} from '@/lib/product-feedback/service'
import { listOwnProductFeedbackQuerySchema, submitProductFeedbackSchema } from '@/lib/product-feedback/types'

async function readMultipart(request: Request) {
  const form = await parseFormData(request)
  const payload = form.get('payload')
  if (typeof payload !== 'string') throw new BadRequestError('The form needs a `payload` field holding the report as JSON.')
  let raw: unknown
  try {
    raw = JSON.parse(payload)
  } catch {
    throw new BadRequestError('The `payload` field is not JSON.')
  }
  const parsed = submitProductFeedbackSchema.safeParse(raw)
  if (!parsed.success) throw new BadRequestError('Invalid request body', parsed.error.issues)
  const files = form.getAll('screenshot').filter((part): part is File => part instanceof File)
  return { input: parsed.data, uploads: await readScreenshotUploads(files) }
}

export const POST = apiRoute(
  async ({ session, request }) => {
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const { input, uploads } = await readMultipart(request)
      return submitProductFeedback(session, input, uploads)
    }
    return submitProductFeedback(session, await parseJsonBody(request, submitProductFeedbackSchema))
  },
  {
    authz: { enforcedBy: 'submitProductFeedback (any member; the row is keyed to session.userId)' },
    limits: { rule: FEEDBACK_REPORT_LIMIT },
    status: 201,
  }
)

export const GET = apiRoute(
  async ({ session, request }) =>
    listOwnProductFeedbackThreads(session, parseQuery(request, listOwnProductFeedbackQuerySchema)),
  {
    authz: { enforcedBy: 'listOwnProductFeedbackThreads (any member; only rows keyed to session.userId)' },
  }
)
