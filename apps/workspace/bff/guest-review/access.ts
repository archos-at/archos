import 'server-only'
import { NotFoundError, ServiceUnavailableError, UnauthorizedError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import type { DrawingReviewPersonRow } from '@/lib/db/schema/drawing-reviews'
import { SCREENED_ONLY } from '@/lib/documents/document-reader'
import { findDocumentInOrg, folderIsInBin } from '@/lib/documents/repository'
import { withTenant } from '@/lib/db/tenant-context'
import { annotatable } from '@/lib/annotations/annotation-access'
import { findReview, type ReviewRecord } from '@/lib/drawing-reviews/repository'
import { usableInternalSecret } from '@/lib/internal-auth'
import { findLink, findLinkBySelector, organizationOfSelector, type GuestLinkRecord } from './repository'
import { guestCookieFrom, readGuestSession } from './session-cookie'
import { selectorOf, tokenMatches } from './token'

export interface GuestContext {
  organizationId: string
  link: GuestLinkRecord
  guestId: string
  name: string
  label: string | null
  document: Document
  review: ReviewRecord
  person: DrawingReviewPersonRow
}

const SESSION_DOMAIN_ENV = 'INTERNAL_API_TOKEN'

export function guestSigningSecret(): string | null {
  return usableInternalSecret(SESSION_DOMAIN_ENV)
}

export function requireGuestSigningSecret(): string {
  const secret = guestSigningSecret()
  if (!secret) throw new ServiceUnavailableError('Guest access is not set up on this deployment.')
  return secret
}

export const linkUsable = (link: Pick<GuestLinkRecord, 'revokedAt' | 'expiresAt'>, now: Date): boolean =>
  link.revokedAt === null && link.expiresAt.getTime() > now.getTime()

async function contextOf(organizationId: string, link: GuestLinkRecord, now: Date): Promise<GuestContext | null> {
  if (!linkUsable(link, now)) return null
  const document = await findDocumentInOrg(link.documentId, organizationId, SCREENED_ONLY)
  if (!document || !annotatable(document) || document.scope === 'personal') return null
  if (await withTenant({ organizationId }, () => folderIsInBin(organizationId, document.folderId))) return null
  const review = await findReview(organizationId, document.id)
  const person = review?.people.find((row) => row.personId === link.guestId && row.external) ?? null
  if (!review || !person) return null
  return {
    organizationId,
    link,
    guestId: link.guestId,
    name: person.name,
    label: person.label,
    document,
    review,
    person,
  }
}

/** The hash is compared even when no link has the selector, so neither the answer nor its timing says which check failed. */
export async function openLink(token: string, now: Date = new Date()): Promise<GuestContext | null> {
  const selector = selectorOf(token)
  const organizationId = selector ? await organizationOfSelector(selector) : null
  const link = organizationId && selector ? await findLinkBySelector(organizationId, selector) : null
  const matches = tokenMatches(token, link?.tokenHash ?? null)
  if (!organizationId || !link || !matches) return null
  return contextOf(organizationId, link, now)
}

/** The guest behind a request's session cookie. Every request reads the link again, so a revoke ends a session at once. */
export async function requireGuest(request: Request, now: Date = new Date()): Promise<GuestContext> {
  const claims = readGuestSession(guestCookieFrom(request), requireGuestSigningSecret(), now.getTime())
  if (!claims) throw new UnauthorizedError('Open the link you were sent again.')
  const link = await findLink(claims.organizationId, claims.linkId)
  const guest = link ? await contextOf(claims.organizationId, link, now) : null
  if (!guest) throw new UnauthorizedError('Open the link you were sent again.')
  return guest
}

export function requireDocument(guest: GuestContext, documentId: string): void {
  if (documentId !== guest.document.id) throw new NotFoundError()
}
