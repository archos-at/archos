import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { getBackendUrl } from '@/lib/backend-proxy'
import { BadRequestError, UpstreamError } from '@/lib/api/errors'
import {
  normRegistryEnvelopeSchema,
  verifyNormResponseSchema,
  type NormRegistryEnvelope,
  type VerifyNormRequest,
  type VerifyNormResponse,
} from './schemas'

const NORMS_TIMEOUT_MS = 30_000

function adminHeaders(): Record<string, string> {
  const token = process.env.ADMIN_TOKEN
  return token ? { 'X-Admin-Token': token } : {}
}

async function readDetail(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  if (!text) return ''
  try {
    const json = JSON.parse(text) as Record<string, unknown>
    for (const key of ['detail', 'error', 'message'] as const) {
      if (typeof json[key] === 'string') return json[key] as string
    }
  } catch {
    // plain-text body — fall through
  }
  return text.slice(0, 500)
}

export async function getNormRegistry(): Promise<NormRegistryEnvelope> {
  let res: Response
  try {
    res = await agentHostFetch(`${getBackendUrl()}/v1/admin/norms`, {
      headers: adminHeaders(),
      signal: AbortSignal.timeout(NORMS_TIMEOUT_MS),
    })
  } catch (error) {
    throw new UpstreamError('Norm registry backend unreachable', error instanceof Error ? error.message : undefined)
  }
  if (!res.ok) {
    throw new UpstreamError(`Norm registry backend returned ${res.status}`)
  }
  const body = await res.json().catch(() => {
    throw new UpstreamError('Norm registry backend returned malformed JSON')
  })
  const parsed = normRegistryEnvelopeSchema.safeParse(body)
  if (!parsed.success) {
    throw new UpstreamError('Norm registry backend returned an unexpected shape')
  }
  return parsed.data
}

export async function verifyNormPointer(payload: VerifyNormRequest): Promise<VerifyNormResponse> {
  let res: Response
  try {
    res = await agentHostFetch(`${getBackendUrl()}/v1/admin/norms/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(NORMS_TIMEOUT_MS),
    })
  } catch (error) {
    throw new UpstreamError('RIS verification backend unreachable', error instanceof Error ? error.message : undefined)
  }
  if (res.status === 400 || res.status === 422) {
    throw new BadRequestError((await readDetail(res)) || 'Ungültige Verifizierungsanfrage')
  }
  if (!res.ok) {
    throw new UpstreamError(`RIS verification backend returned ${res.status}`)
  }
  const body = await res.json().catch(() => {
    throw new UpstreamError('RIS verification backend returned malformed JSON')
  })
  const parsed = verifyNormResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new UpstreamError('RIS verification backend returned an unexpected shape')
  }
  return parsed.data
}
