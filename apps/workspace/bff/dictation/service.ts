import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { captureServer } from '@/lib/analytics/posthog-server'
import {
  BadRequestError,
  PayloadTooLargeError,
  ServiceUnavailableError,
  UpstreamError,
} from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import {
  MAX_DICTATION_AUDIO_BYTES,
  MAX_DICTATION_DURATION_MS,
  dictationFormatOf,
  type DictationResult,
} from './contract'

const BACKEND_TIMEOUT_MS = 300_000

export type DictationSecondsBucket = 'lt10' | '10to60' | '60to300' | 'gt300'

export const dictationSecondsBucket = (durationMs: number | null): DictationSecondsBucket | undefined => {
  if (durationMs === null) return undefined
  if (durationMs < 10_000) return 'lt10'
  if (durationMs <= 60_000) return '10to60'
  return durationMs <= 300_000 ? '60to300' : 'gt300'
}

export interface DictationInput {
  audio: Blob
  durationMs: number | null
  locale: string | null
  context?: string | null
  part?: number | null
  previous?: string | null
  polish?: boolean
}

interface BackendDictationResponse {
  text?: string
  transcript?: string
  polished?: boolean
  error?: string | null
}

function toApiError(code: string): Error {
  switch (code) {
    case 'audio_too_large':
      return new PayloadTooLargeError(MAX_DICTATION_AUDIO_BYTES)
    case 'audio_invalid':
      return new BadRequestError('The recording could not be read.')
    case 'transcription_not_configured':
      return new ServiceUnavailableError('Voice input is not configured.')
    default:
      return new UpstreamError('The recording could not be transcribed.')
  }
}

function checkedFormat(audio: Blob): string {
  if (audio.size === 0) throw new BadRequestError('The recording is empty.')
  if (audio.size > MAX_DICTATION_AUDIO_BYTES) throw new PayloadTooLargeError(MAX_DICTATION_AUDIO_BYTES)
  const format = dictationFormatOf(audio.type)
  if (!format) throw new BadRequestError('Unsupported audio format.')
  return format
}

async function postToBackend(session: AuthorizedSession, body: object): Promise<Response> {
  const backendUrl = getBackendUrl()
  const serviceHeaders = internalServiceHeaders(backendUrl)
  try {
    return await agentHostFetch(`${backendUrl}/v1/dictation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...serviceHeaders,
        'x-organization-id': session.organizationId,
        'x-user-id': session.userId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    })
  } catch (error) {
    console.warn('[Dictation] Backend unreachable or timed out:', error)
    throw new UpstreamError('The recording could not be transcribed.')
  }
}

export async function transcribeDictation(
  session: AuthorizedSession,
  input: DictationInput,
): Promise<DictationResult> {
  const format = checkedFormat(input.audio)
  const audioBase64 = Buffer.from(await input.audio.arrayBuffer()).toString('base64')
  const durationMs =
    input.durationMs === null ? null : Math.min(Math.max(Math.round(input.durationMs), 0), MAX_DICTATION_DURATION_MS)

  const response = await postToBackend(session, {
    audio_base64: audioBase64,
    format,
    duration_ms: durationMs,
    locale: input.locale,
    context: input.context || null,
    previous: input.previous || null,
    polish: input.polish ?? true,
  })
  if (!response.ok) {
    console.error('[Dictation] Backend error:', response.status, await response.text().catch(() => ''))
    throw new UpstreamError('The recording could not be transcribed.')
  }

  const data = (await response.json()) as BackendDictationResponse
  if (data.error) {
    console.warn('[Dictation] Transcription degraded:', data.error)
    throw toApiError(data.error)
  }
  const text = typeof data.text === 'string' ? data.text : ''
  const transcript = typeof data.transcript === 'string' ? data.transcript : text
  const polished = data.polished === true
  captureServer({
    event: 'dictation_used',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: {
      seconds_bucket: dictationSecondsBucket(durationMs),
      empty: transcript.trim() === '',
      polished,
      part: input.part ?? 0,
      last: input.polish ?? true,
    },
  })
  return { text, transcript, polished }
}
