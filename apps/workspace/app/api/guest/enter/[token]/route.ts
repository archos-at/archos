import { publicApiRoute } from '@/lib/api/handler'
import { enterByLink } from '@/lib/guest-review/entry'

type Params = { token: string }

export const GET = publicApiRoute<Params>(async ({ request, params }) => enterByLink(request, params.token), {
  why:
    'The door a guest link opens (ADR-0214): a guest has no account, so no session can reach it. Authorization is the ' +
    'link token itself, 48 random bytes of which only a SHA-256 is stored, compared in constant time, bound to one guest ' +
    'and one document, and refused alike when unknown, revoked, expired or no longer in the round. Charged per client ' +
    'and per deployment before any lookup. It only sets a signed guest cookie scoped to /api/guest and redirects.',
})
