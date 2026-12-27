import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { z } from 'zod'
import { ApiError, ServiceUnavailableError, UpstreamError } from '@/lib/api/errors'
import { getChatBackendUrl } from '@/lib/backend-url'
import { InternalServiceUnavailableError, internalServiceHeaders } from '@/lib/internal-auth'
import type { ServedDesignSystem } from './folder'
import type { DesignPreviewFormat } from '@/shared/design-systems/preview'

export const DESIGN_PREVIEW_PATH = '/v1/internal/design-preview'

const PREVIEW_TIMEOUT_MS = 120_000

export interface DesignSampleRequest {
  readonly format: DesignPreviewFormat
  readonly design: ServedDesignSystem
  readonly skill: { path: string; base64: string }[]
  readonly imports: { name: string; files: { path: string; base64: string }[] }[]
}

const sampleSchema = z.object({
  format: z.string(),
  name: z.string().min(1),
  mediaType: z.string().min(1),
  base64: z.string(),
})
export type DesignSample = z.infer<typeof sampleSchema>

const UNAVAILABLE =
  'No sample can be made right now: the code runner is not reachable. Try again shortly.'

function headersFor(base: string): Record<string, string> {
  try {
    return { 'content-type': 'application/json', ...internalServiceHeaders(base) }
  } catch (error) {
    if (error instanceof InternalServiceUnavailableError)
      throw new ServiceUnavailableError(UNAVAILABLE)
    throw error
  }
}

async function reasonOf(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { detail?: { error?: unknown } } | null
  return typeof body?.detail?.error === 'string'
    ? body.detail.error
    : `the chat tier answered ${response.status}`
}

/** The chat tier runs the format skill's own sample script with the system mounted, as a run makes files. */
export async function makeDesignSample(request: DesignSampleRequest): Promise<DesignSample> {
  const base = getChatBackendUrl()
  if (!base) throw new ServiceUnavailableError(UNAVAILABLE)
  let response: Response
  try {
    response = await agentHostFetch(`${base}${DESIGN_PREVIEW_PATH}`, {
      method: 'POST',
      headers: headersFor(base),
      body: JSON.stringify(request),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
    })
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ServiceUnavailableError(UNAVAILABLE)
  }
  if (response.status === 503) throw new ServiceUnavailableError(UNAVAILABLE)
  if (response.status === 422) {
    throw new ApiError(
      502,
      'PREVIEW_FAILED',
      'The sample could not be made in this design system.',
      { reason: await reasonOf(response) }
    )
  }
  if (!response.ok)
    throw new UpstreamError('The sample could not be made.', { reason: await reasonOf(response) })
  return sampleSchema.parse(await response.json())
}
