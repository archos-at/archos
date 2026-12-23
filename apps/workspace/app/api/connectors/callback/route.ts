import { NextResponse } from 'next/server'
import { ApiError } from '@/lib/api/errors'
import { apiRoute, parseQuery } from '@/lib/api/handler'
import type { AuthorizedSession } from '@/lib/auth/types'
import { OWN_CONNECTORS_PAGE } from '@/lib/connectors/pages'
import { finishConnectorSignIn, type SignInOutcome } from '@/lib/connectors/signing-in'
import { connectorCallbackQuery } from '@/lib/connectors/wire'
import { appOriginOf } from '@/lib/app-origin'

async function outcomeOf(session: AuthorizedSession, request: Request): Promise<SignInOutcome | { connectorId: null; problem: 'failed' }> {
  try {
    const { state, code, iss } = parseQuery(request, connectorCallbackQuery)
    return await finishConnectorSignIn(session, { state, code, iss }, request)
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('[connectors] a sign-in could not be finished', error)
    return { connectorId: null, problem: 'failed' }
  }
}

export const GET = apiRoute(
  async ({ session, request }) => {
    const { connectorId, problem } = await outcomeOf(session, request)
    const page = new URL(OWN_CONNECTORS_PAGE, appOriginOf() ?? request.url)
    if (problem) page.searchParams.set('problem', problem)
    if (connectorId) page.searchParams.set(problem ? 'connector' : 'connected', connectorId)
    return NextResponse.redirect(page, 303)
  },
  { authz: { enforcedBy: 'finishConnectorSignIn (only the person who started this sign-in, once, within ten minutes)' } },
)
