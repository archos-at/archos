import 'server-only'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import type { OffsetPage } from '@/lib/api/offset-page'
import { getDb } from '@/lib/db'
import { reviewGuests, type ReviewGuestRow } from '@/lib/db/schema/drawing-reviews'
import { reviewGuestLinks, type ReviewGuestLinkRow } from '@/lib/db/schema/review-guest-links'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'

export interface GuestLinkRecord extends ReviewGuestLinkRow {
  guest: ReviewGuestRow
}

/** The one read past the tenant: which organization a selector belongs to. Everything after runs under it. */
export async function organizationOfSelector(selector: string): Promise<string | null> {
  const rows = await withPlatformAccess('guest link entry: a guest has no session, so the link names the organization', () =>
    getDb().execute<{ organization_id: string | null }>(
      sql`SELECT review_guest_link_organization(${selector}) AS organization_id`
    )
  )
  return rows[0]?.organization_id ?? null
}

const linkWithGuest = { link: reviewGuestLinks, guest: reviewGuests }

function joined(rows: { link: ReviewGuestLinkRow; guest: ReviewGuestRow }[]): GuestLinkRecord[] {
  return rows.map(({ link, guest }) => ({ ...link, guest }))
}

export async function findLinkBySelector(organizationId: string, selector: string): Promise<GuestLinkRecord | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select(linkWithGuest)
      .from(reviewGuestLinks)
      .innerJoin(reviewGuests, and(eq(reviewGuests.id, reviewGuestLinks.guestId), eq(reviewGuests.organizationId, organizationId)))
      .where(and(eq(reviewGuestLinks.organizationId, organizationId), eq(reviewGuestLinks.tokenSelector, selector)))
      .limit(1)
  )
  return joined(rows)[0] ?? null
}

export async function findLink(organizationId: string, linkId: string): Promise<GuestLinkRecord | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select(linkWithGuest)
      .from(reviewGuestLinks)
      .innerJoin(reviewGuests, and(eq(reviewGuests.id, reviewGuestLinks.guestId), eq(reviewGuests.organizationId, organizationId)))
      .where(and(eq(reviewGuestLinks.organizationId, organizationId), eq(reviewGuestLinks.id, linkId)))
      .limit(1)
  )
  return joined(rows)[0] ?? null
}

export async function listDocumentLinks(organizationId: string, documentId: string, page: OffsetPage): Promise<GuestLinkRecord[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select(linkWithGuest)
      .from(reviewGuestLinks)
      .innerJoin(reviewGuests, and(eq(reviewGuests.id, reviewGuestLinks.guestId), eq(reviewGuests.organizationId, organizationId)))
      .where(and(eq(reviewGuestLinks.organizationId, organizationId), eq(reviewGuestLinks.documentId, documentId)))
      .orderBy(desc(reviewGuestLinks.createdAt), desc(reviewGuestLinks.id))
      .limit(page.limit + 1)
      .offset(page.offset)
  )
  return joined(rows)
}

export async function insertLink(input: {
  organizationId: string
  guestId: string
  documentId: string
  selector: string
  hash: string
  createdBy: string
  createdAt: Date
  expiresAt: Date
}): Promise<ReviewGuestLinkRow> {
  const [row] = await withTenant({ organizationId: input.organizationId }, () =>
    getDb()
      .insert(reviewGuestLinks)
      .values({
        organizationId: input.organizationId,
        guestId: input.guestId,
        documentId: input.documentId,
        tokenSelector: input.selector,
        tokenHash: input.hash,
        createdBy: input.createdBy,
        createdAt: input.createdAt,
        expiresAt: input.expiresAt,
      })
      .returning()
  )
  return row as ReviewGuestLinkRow
}

export async function revokeLink(organizationId: string, documentId: string, linkId: string, by: string, at: Date): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(reviewGuestLinks)
      .set({ revokedBy: by, revokedAt: at })
      .where(
        and(
          eq(reviewGuestLinks.organizationId, organizationId),
          eq(reviewGuestLinks.documentId, documentId),
          eq(reviewGuestLinks.id, linkId),
          isNull(reviewGuestLinks.revokedAt)
        )
      )
      .returning({ id: reviewGuestLinks.id })
  )
  return rows.length > 0
}

export async function touchLink(organizationId: string, linkId: string, at: Date): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(reviewGuestLinks)
      .set({ lastUsedAt: at })
      .where(and(eq(reviewGuestLinks.organizationId, organizationId), eq(reviewGuestLinks.id, linkId)))
  )
}

export async function findGuestByEmail(organizationId: string, email: string): Promise<ReviewGuestRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewGuests)
      .where(and(eq(reviewGuests.organizationId, organizationId), sql`lower(${reviewGuests.email}) = lower(${email})`))
      .limit(1)
  )
  return row ?? null
}

export async function insertGuest(input: {
  organizationId: string
  name: string
  email: string | null
  company: string | null
  createdBy: string
}): Promise<ReviewGuestRow> {
  const [row] = await withTenant({ organizationId: input.organizationId }, () =>
    getDb()
      .insert(reviewGuests)
      .values({ id: `guest_${randomUUID()}`, ...input })
      .returning()
  )
  return row as ReviewGuestRow
}

export async function updateGuest(
  organizationId: string,
  guestId: string,
  fields: { name: string; company: string | null }
): Promise<ReviewGuestRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(reviewGuests)
      .set(fields)
      .where(and(eq(reviewGuests.organizationId, organizationId), eq(reviewGuests.id, guestId)))
      .returning()
  )
  return row ?? null
}
