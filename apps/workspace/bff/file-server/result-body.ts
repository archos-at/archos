import 'server-only'
import { declaredContentLength, readBoundedBody } from '@/lib/api/bounded-body'
import { BadRequestError } from '@/lib/api/errors'
import { callResultSchema, FILE_SERVER_LIMITS, fromProgram, type CallResult } from './wire'

const ENVELOPE_BYTES = 10_000

export async function resultFrom(request: Request): Promise<CallResult> {
  const expectedLength = declaredContentLength(request)
  const bytes = await readBoundedBody(request, { expectedLength, maxBytes: FILE_SERVER_LIMITS.resultBytes + ENVELOPE_BYTES })
  try {
    return fromProgram(callResultSchema).parse(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    throw new BadRequestError('The result is not one this workspace reads.')
  }
}
