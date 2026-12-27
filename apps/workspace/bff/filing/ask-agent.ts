import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import type { z } from 'zod'
import { getBackendUrl } from '@/lib/backend-proxy'

interface AgentAnswer {
  error?: string | null
  trace_id?: string | null
}

export type AskedAgent<T> = { data: T; error: null; traceId: string | null } | { data: null; error: string; traceId: string | null }

export async function askAgent<T extends AgentAnswer>(
  organizationId: string,
  path: string,
  body: object,
  answerSchema: z.ZodType<T>,
  timeoutMs: number
): Promise<AskedAgent<T>> {
  try {
    const response = await agentHostFetch(`${getBackendUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-organization-id': organizationId },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return { data: null, error: `backend_${response.status}`, traceId: null }
    const parsed = answerSchema.safeParse(await response.json())
    if (!parsed.success) return { data: null, error: 'response_malformed', traceId: null }
    const traceId = parsed.data.trace_id ?? null
    if (parsed.data.error) return { data: null, error: parsed.data.error, traceId }
    return { data: parsed.data, error: null, traceId }
  } catch {
    return { data: null, error: 'backend_unreachable', traceId: null }
  }
}
