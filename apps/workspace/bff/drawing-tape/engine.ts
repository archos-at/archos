import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import type { ZodError, ZodType } from 'zod'
import { kindOf } from '@/lib/conversation-context/types'
import { ApiError, ForbiddenError, ServiceUnavailableError, UpstreamError, isAuthzRefusal } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-url'
import type { Document } from '@/lib/db/schema/documents'
import { InternalServiceUnavailableError, internalServiceHeaders } from '@/lib/internal-auth'
import { signedEnvelopeHeaders } from '@/lib/turns/signed-envelope'
import { TurnBudgetExhaustedError } from '@/lib/turns/turn-context'

const ENGINE_TIMEOUT_MS = 125_000

function failureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown'
  const { code } = (error.cause ?? {}) as { code?: unknown }
  return typeof code === 'string' ? code : error.name
}

/** The field that did not fit, without its list positions: one fault stays one code. */
function misfit(error: ZodError): string {
  const field = error.issues[0]?.path.filter((part) => typeof part !== 'number').join('.')
  return `unreadable:${field || 'body'}`
}

async function engineHeaders(session: AuthorizedSession, document: Document, base: string) {
  const secret = process.env.INTERNAL_API_TOKEN
  let token: Record<string, string> | null = null
  try {
    token = internalServiceHeaders(base)
  } catch (error) {
    if (!(error instanceof InternalServiceUnavailableError)) throw error
  }
  if (!token || !secret) throw new ServiceUnavailableError('The measuring service is not configured')
  try {
    const request = { projectId: document.projectId ?? undefined, kind: kindOf(null, 'ui'), document }
    return { ...(await signedEnvelopeHeaders(session, secret, request)), ...token }
  } catch (error) {
    if (error instanceof TurnBudgetExhaustedError) throw new ApiError(429, 'BUDGET_EXHAUSTED', error.message)
    if (isAuthzRefusal(error)) throw new ForbiddenError('You cannot measure on this document')
    throw error
  }
}

export async function askTapeEngine<T>(
  session: AuthorizedSession,
  document: Document,
  path: string,
  fields: Record<string, unknown>,
  schema: ZodType<T>
): Promise<T> {
  const base = getBackendUrl()
  const headers = await engineHeaders(session, document, base)
  let response: Response
  try {
    response = await agentHostFetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({
        file_name: document.filename,
        document_id: document.id,
        collection: document.collectionName,
        ...fields,
        stated_kinds: ['pdf'],
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
    })
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new UpstreamError('The measuring service could not be reached', { operation: path, code: failureCode(error) })
  }
  if (!response.ok) {
    throw new UpstreamError(`The measuring service answered HTTP ${response.status}`, { operation: path, code: `HTTP_${response.status}` })
  }
  const parsed = schema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) {
    throw new UpstreamError('The measuring service answered in a form this build does not read', {
      operation: path,
      code: misfit(parsed.error),
    })
  }
  return parsed.data
}
