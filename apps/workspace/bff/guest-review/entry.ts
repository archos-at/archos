import 'server-only'
import { GUEST_LINK_CLIENT_LIMIT, GUEST_LINK_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'
import { openLink, requireGuestSigningSecret } from './access'
import { touchLink } from './repository'
import {
  GUEST_SESSION_SECONDS,
  clearedGuestSessionCookie,
  cookieIsSecure,
  guestSessionCookie,
  signGuestSession,
} from './session-cookie'

export const GUEST_PAGE = '/g'
export const GUEST_PAGE_REFUSED = `${GUEST_PAGE}?link=closed`

/** The gateway appends the address it saw; whatever stands before it in X-Forwarded-For, the client wrote. */
const clientOf = (request: Request): string =>
  request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || request.headers.get('x-real-ip')?.trim() || 'unknown'

function redirect(location: string, cookie: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      'Set-Cookie': cookie,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

/** Every bad token, whatever is wrong with it, gets the same answer (ADR-0214). */
export async function enterByLink(request: Request, token: string, now: Date = new Date()): Promise<Response> {
  const secret = requireGuestSigningSecret()
  await enforceLimit(GUEST_LINK_CLIENT_LIMIT, clientOf(request))
  await enforceLimit(GUEST_LINK_LIMIT, 'deployment')
  const secure = cookieIsSecure(request)
  const guest = await openLink(token, now)
  if (!guest) return redirect(GUEST_PAGE_REFUSED, clearedGuestSessionCookie(secure))
  await touchLink(guest.organizationId, guest.link.id, now)
  const endsAt = Math.min(now.getTime() + GUEST_SESSION_SECONDS * 1000, guest.link.expiresAt.getTime())
  const value = signGuestSession({ organizationId: guest.organizationId, linkId: guest.link.id, exp: Math.floor(endsAt / 1000) }, secret)
  return redirect(GUEST_PAGE, guestSessionCookie(value, (endsAt - now.getTime()) / 1000, secure))
}
