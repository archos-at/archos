import 'server-only'
import { z } from 'zod'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { nextOffsetCursor, offsetPageOf } from '@/lib/api/offset-page'
import { configuredAppOrigin } from '@/lib/app-origin'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isUniqueViolation } from '@/lib/db/errors'
import type { ReviewGuestRow } from '@/lib/db/schema/drawing-reviews'
import { announce } from '@/lib/annotations/annotation-events'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isReviewInvitesEnabled } from '@/lib/authz/feature-flags'
import { openReviewOf } from '@/lib/drawing-reviews/service'
import { updateReview } from '@/lib/drawing-reviews/repository'
import { linkUsable } from './access'
import {
  findGuestByEmail,
  insertGuest,
  insertLink,
  listDocumentLinks,
  revokeLink,
  updateGuest,
  type GuestLinkRecord,
} from './repository'
import { mintLinkToken } from './token'
import {
  inviteGuestRequestSchema,
  type GuestLinkListQuery,
  type GuestLinkListResponse,
  type GuestLinkView,
  type InviteGuestRequest,
  type InviteGuestResponse,
} from './wire'

const DAY_MS = 24 * 60 * 60 * 1000

export function guestLinkView(link: GuestLinkRecord, now: Date): GuestLinkView {
  return {
    id: link.id,
    documentId: link.documentId,
    guestId: link.guestId,
    name: link.guest.name,
    email: link.guest.email,
    company: link.guest.company,
    state: link.revokedAt ? 'revoked' : linkUsable(link, now) ? 'active' : 'expired',
    createdBy: link.createdBy,
    createdAt: link.createdAt.toISOString(),
    expiresAt: link.expiresAt.toISOString(),
    revokedAt: link.revokedAt ? link.revokedAt.toISOString() : null,
    lastUsedAt: link.lastUsedAt ? link.lastUsedAt.toISOString() : null,
  }
}

export function guestLinkUrl(token: string, requestOrigin: string): string {
  return `${configuredAppOrigin() ?? requestOrigin}/g/${token}`
}

async function guestFor(session: AuthorizedSession, input: { name: string; email: string | null; company: string | null }): Promise<ReviewGuestRow> {
  const { organizationId } = session
  const known = input.email ? await findGuestByEmail(organizationId, input.email) : null
  if (known) return (await updateGuest(organizationId, known.id, { name: input.name, company: input.company ?? known.company })) ?? known
  try {
    return await insertGuest({ organizationId, ...input, createdBy: session.userId })
  } catch (error) {
    const raced = input.email && isUniqueViolation(error, 'uniq_review_guests_email') ? await findGuestByEmail(organizationId, input.email) : null
    if (raced) return raced
    throw error
  }
}

export async function listGuestLinks(
  session: AuthorizedSession,
  documentId: string,
  query: GuestLinkListQuery = {}
): Promise<GuestLinkListResponse> {
  const doc = await requireWritableDocument(session, documentId)
  const page = offsetPageOf(query)
  const fetched = await listDocumentLinks(session.organizationId, doc.id, page)
  const now = new Date()
  return { links: fetched.slice(0, page.limit).map((link) => guestLinkView(link, now)), nextCursor: nextOffsetCursor(page, fetched.length) }
}

/** The token is in this answer once and never again: only its hash is kept. */
export async function inviteGuest(
  session: AuthorizedSession,
  documentId: string,
  input: InviteGuestRequest,
  requestOrigin: string
): Promise<InviteGuestResponse> {
  if (!isReviewInvitesEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.reviewInvites)
  const parsed = inviteGuestRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  if (doc.scope === 'personal') throw new UnprocessableError('A personal file is not reviewed with guests.')
  const guest = await guestFor(session, { name: parsed.name, email: parsed.email ?? null, company: parsed.company ?? null })
  const minted = mintLinkToken()
  const now = new Date()
  const row = await insertLink({
    organizationId: session.organizationId,
    guestId: guest.id,
    documentId: doc.id,
    selector: minted.selector,
    hash: minted.hash,
    createdBy: session.userId,
    createdAt: now,
    expiresAt: new Date(now.getTime() + parsed.expiresInDays * DAY_MS),
  })
  const person = { personId: guest.id, name: guest.name, role: parsed.role, label: parsed.label ?? guest.company ?? null, external: true as const }
  const review = await openReviewOf(session.organizationId, doc.id)
  const joins = review !== null && !review.people.some((member) => member.personId === guest.id)
  if (review && joins) {
    await updateReview({
      organizationId: session.organizationId,
      reviewId: review.id,
      people: [
        ...review.people.map(({ personId, name, role, label, external }) => ({ personId, name, role, label, external })),
        person,
      ],
      by: session.userId,
    })
    announce(session, doc.id, [], 'updated', { kind: 'person' })
  }
  return {
    link: guestLinkView({ ...row, guest }, now),
    url: guestLinkUrl(minted.token, requestOrigin),
    person,
    addedToRound: joins,
  }
}

export async function revokeGuestLink(session: AuthorizedSession, documentId: string, linkId: string): Promise<{ revoked: string }> {
  const doc = await requireWritableDocument(session, documentId)
  if (!z.guid().safeParse(linkId).success) throw new NotFoundError()
  const done = await revokeLink(session.organizationId, doc.id, linkId, session.userId, new Date())
  if (!done) throw new NotFoundError()
  return { revoked: linkId }
}
