import 'server-only'

import { BadRequestError, ForbiddenError, UnauthorizedError } from '@/lib/api/errors'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import {
  REQUEST_CONTEXT_MAX_AGE_MS,
  verifyRequestContextEnvelope,
  type VerifiedRequestContext,
} from '@/lib/request-context'

export const FINISHED_ANSWER_CONTEXT_MAX_AGE_MS = 2 * REQUEST_CONTEXT_MAX_AGE_MS

export function requireVerifiedContext(
  request: Request,
  maxAgeMs: number = REQUEST_CONTEXT_MAX_AGE_MS,
): VerifiedRequestContext {
  const context = verifyRequestContextEnvelope(
    request.headers.get('X-Request-Context'),
    request.headers.get('X-Request-Context-Sig'),
    process.env.INTERNAL_API_TOKEN,
    Date.now(),
    maxAgeMs,
  )
  if (!context) throw new UnauthorizedError('Missing or invalid request context envelope')
  return context
}

export function requireEnvelopeProject(
  context: VerifiedRequestContext,
  projectId: string,
): void {
  if (!context.projectId) return
  if (context.projectId === projectId) return
  throw new BadRequestError('projectId does not match the request context envelope', {
    projectId,
  })
}

export async function requirePinnedSession(
  context: VerifiedRequestContext,
): Promise<AuthorizedSession> {
  const session = await resolvePinnedRequesterSessionStrict({
    userId: context.userId,
    email: null,
    organizationId: context.organizationId,
  })
  if (!session) throw new ForbiddenError('The requesting user is no longer a member here')
  return session
}
