import { json, request, type AnnotationFetch } from '@/lib/annotations/client'
import {
  guestLinkListResponseSchema,
  guestSessionViewSchema,
  inviteGuestResponseSchema,
  type GuestLinkView,
  type GuestSessionView,
  type InviteGuestRequest,
  type InviteGuestResponse,
} from './wire'

const defaultFetch: AnnotationFetch = (path, init) => fetch(path, init)

const linksPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/review/guests`

export const listGuestLinks = (documentId: string, run: AnnotationFetch = defaultFetch): Promise<GuestLinkView[]> =>
  request(run, linksPath(documentId), {}, (body) => guestLinkListResponseSchema.parse(body).links)

export const inviteGuest = (documentId: string, input: InviteGuestRequest, run: AnnotationFetch = defaultFetch): Promise<InviteGuestResponse> =>
  request(run, linksPath(documentId), json('POST', input), (body) => inviteGuestResponseSchema.parse(body))

export const revokeGuestLink = (documentId: string, linkId: string, run: AnnotationFetch = defaultFetch): Promise<void> =>
  request(run, `${linksPath(documentId)}/${encodeURIComponent(linkId)}`, { method: 'DELETE' }, () => undefined)

/** The guest's own session: who they are, and the one sheet their link opens. Null when there is none. */
export async function readGuestSession(run: AnnotationFetch = defaultFetch): Promise<GuestSessionView | null> {
  const response = await run('/api/guest/session', { cache: 'no-store' })
  if (response.status === 401 || response.status === 404) return null
  if (!response.ok) throw new Error(`The guest session answered ${response.status}`)
  return guestSessionViewSchema.parse(await response.json())
}
