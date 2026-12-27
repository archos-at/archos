import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { changeUserPreferences, findUserPreferences } from './repository'

export async function getUserPreferences(session: AuthorizedSession): Promise<Record<string, unknown>> {
  return (await findUserPreferences(session.userId, session.organizationId)) ?? {}
}

/** `patch` may be worked out from what is stored; it then replaces the top-level keys it names. */
export async function mergeUserPreferences(
  session: AuthorizedSession,
  patch: Record<string, unknown> | ((current: Record<string, unknown>) => Record<string, unknown>),
): Promise<Record<string, unknown>> {
  return changeUserPreferences(session.userId, session.organizationId, typeof patch === 'function' ? patch : () => patch)
}
