import 'server-only'
import { connection } from 'next/server'
import { ForbiddenError } from '@/lib/api/errors'
import { configuredAppOrigin } from '@/lib/app-origin'
import { runWithTenantSlot, withTenant } from '@/lib/db/tenant-context'
import { requireGuest, type GuestContext } from '@/lib/guest-review/access'
import { DEFAULT_MUTATION_LIMIT, GUEST_REQUEST_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'
import type { LimitRule } from '@/lib/limits/types'
import { errorResponse, resolveParams, successResponse, type NextRouteContext } from './handler'

export interface GuestApiContext<TParams = Record<string, never>> {
  request: Request
  guest: GuestContext
  params: TParams
}

interface GuestRouteOptions {
  readonly authz: { readonly enforcedBy: string }
  readonly limit?: LimitRule
  readonly status?: number
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function requireSameOrigin(request: Request, appOrigin: string | null = configuredAppOrigin()): void {
  const origin = request.headers.get('origin')
  const allowed = new Set([new URL(request.url).origin, ...(appOrigin ? [appOrigin] : [])])
  if (!origin || !allowed.has(origin)) throw new ForbiddenError('A guest writes from the review page only.')
}

export const guestSubject = (guest: Pick<GuestContext, 'organizationId' | 'guestId'>): string =>
  `${guest.organizationId}:${guest.guestId}`

/** No member session and no permission check: the cookie's link, document and round, read again per request (ADR-0214). */
export function guestApiRoute<TParams = Record<string, string | string[]>>(
  handler: (ctx: GuestApiContext<TParams>) => Promise<unknown>,
  options: GuestRouteOptions
) {
  return async (request: Request, context?: NextRouteContext): Promise<Response> => {
    await connection()
    return runWithTenantSlot(async () => {
      try {
        if (MUTATING_METHODS.has(request.method.toUpperCase())) requireSameOrigin(request)
        const guest = await requireGuest(request)
        await enforceLimit(GUEST_REQUEST_LIMIT, guestSubject(guest))
        if (MUTATING_METHODS.has(request.method.toUpperCase())) await enforceLimit(options.limit ?? DEFAULT_MUTATION_LIMIT, guestSubject(guest))
        const params = (await resolveParams(context)) as TParams
        const result = await withTenant({ organizationId: guest.organizationId }, () => handler({ request, guest, params }))
        return successResponse(result, options.status ?? 200)
      } catch (error) {
        return errorResponse(error, request)
      }
    })
  }
}
