import type { Locale } from '@/i18n/config'
import { ApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ApplyManyRequest, ApplyManyResponse } from './apply-many-wire'
import { applyProposal } from './service'

export async function applyProposals(
  session: AuthorizedSession,
  { proposalIds }: ApplyManyRequest,
  request: Request,
  locale: Locale
): Promise<ApplyManyResponse> {
  const results: ApplyManyResponse['results'] = []
  for (const id of new Set(proposalIds)) {
    results.push(await applyOne(session, id, request, locale))
  }
  return { results }
}

async function applyOne(
  session: AuthorizedSession,
  id: string,
  request: Request,
  locale: Locale
): Promise<ApplyManyResponse['results'][number]> {
  try {
    return { id, proposal: await applyProposal(session, id, request, { locale }) }
  } catch (error) {
    if (error instanceof ApiError) return { id, error: error.message, code: error.code }
    console.error('[proposals] apply-many: an unexpected failure', id, error)
    return { id, error: 'The outcome is not known; read the proposal again.', code: 'OUTCOME_UNKNOWN' }
  }
}
