/**
 * @vitest-environment node
 *
 * A guest by link (ADR-0214, migration 0299) against a REAL Postgres through
 * the restricted runtime role, driven through the route handlers a browser
 * reaches:
 *
 *   bash scripts/rls-test-db.sh --only bff/guest-review/guest-api.integration.spec.ts
 *
 * What it proves:
 *   - inviting someone keeps only the hash of the link and adds them to the open round;
 *   - a good link starts a session scoped to the guest API; an unknown, revoked or
 *     expired one gets the same answer, and one client is held after five tries;
 *   - the guest sees what is shared with them and nothing of an office-only item:
 *     not in the list, not by id, not to change and not to answer;
 *   - an item of another document is not there for them, even shared with every guest;
 *   - they add photos to what they raise and answer, see those of the items they see, and take back their own;
 *   - a write without the page's origin is refused;
 *   - a withdrawn link, or a guest taken out of the round, ends the session at once;
 *   - with review-invites off no link is minted, and those already out can still be ended;
 *   - a sheet filed in a folder opens, the folder's bin ends the session, and a closed round takes no note.
 */

import { createHash, randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PHOTO_BYTES } from '@/lib/annotation-photos/photo-bytes.fixtures'

const invites = vi.hoisted(() => ({ on: true }))
vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/feature-flags')>()),
  isReviewInvitesEnabled: () => invites.on,
}))
const stored = vi.hoisted(() => new Map<string, Uint8Array>())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: {
    upload: async (_org: string, id: string, upload: { body: BodyInit }) => {
      stored.set(id, new Uint8Array(await new Response(upload.body).arrayBuffer()))
    },
    bytes: async (_org: string, id: string) => new Response(stored.get(id) as BodyInit),
    forgetFile: async (_org: string, id: string) => void stored.delete(id),
  },
}))
vi.mock('@/lib/malware-scan/client', () => ({
  scanForMalware: async () => ({
    status: 'clean',
    engine: { version: 'ClamAV 1.5.4', signatures: 28157, signaturesPublishedAt: new Date('2026-12-04T06:00:00Z') },
  }),
}))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn(async () => undefined) }))
vi.mock('@/lib/annotations/annotation-events', () => ({ announce: vi.fn() }))
vi.mock('@/lib/annotations/annotation-views', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/annotations/annotation-views')>()),
  directoryNames: async () => new Map([['user_guest_office', { name: 'Miriam Koch' }]]),
}))
vi.mock('@/lib/annotations/annotation-access', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/annotations/annotation-access')>()
  return {
    ...actual,
    requireWritableDocument: async (session: AuthorizedSession, documentId: string) => {
      const { findDocumentInOrg } = await import('@/lib/documents/repository')
      const { SCREENED_ONLY } = await import('@/lib/documents/document-reader')
      const doc = await findDocumentInOrg(documentId, session.organizationId, SCREENED_ONLY)
      if (!doc) throw new Error('test document missing')
      return doc
    },
  }
})

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_guests_${STAMP}`
const OFFICE = 'user_guest_office'
const ANNA = 'user_guest_anna'
const SECRET = `OFFICE ONLY ${STAMP}: client pays late`
const APP = 'https://app.test'

describe('the guest suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('a guest by link against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let office: typeof import('./office-service')
  let annotations: typeof import('@/lib/annotations/repository')
  let reviews: typeof import('@/lib/drawing-reviews/repository')
  let enter: typeof import('@/app/api/guest/enter/[token]/route')
  let session: typeof import('@/app/api/guest/session/route')
  let items: typeof import('@/app/api/guest/review/items/route')
  let item: typeof import('@/app/api/guest/review/items/[annotationId]/route')
  let replies: typeof import('@/app/api/guest/review/items/[annotationId]/replies/route')
  let round: typeof import('@/app/api/guest/review/route')
  let photos: typeof import('@/app/api/guest/review/photos/route')
  let photo: typeof import('@/app/api/guest/review/photos/[photoId]/route')

  const ids = { project: '', document: '', other: '', review: '', guest: '', link: '', shared: '', hidden: '', elsewhere: '' }
  const state = { token: '', cookie: '' }
  const officeSession = { organizationId: ORG, userId: OFFICE } as unknown as AuthorizedSession
  let client = 0
  const nextClient = () => `203.0.113.${(client += 1)}`

  const inOrg = <T>(run: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: OFFICE }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function document(filename: string): Promise<string> {
    return first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', ${filename}, gen_random_uuid(),
                  ${`proj_guest_${STAMP}`}, ${OFFICE}, 'completed', 'clean') returning id`)
      )
    )
  }

  async function mark(documentId: string, extra: Partial<import('@/lib/annotations/repository').NewAnnotationValues>): Promise<string> {
    const [row] = await annotations.insertDocumentAnnotations({
      organizationId: ORG,
      documentId,
      versionId: null,
      authorKind: 'person',
      createdBy: OFFICE,
      marks: [
        {
          page: 1,
          shape: 'point',
          x: 0.4,
          y: 0.4,
          w: null,
          h: null,
          kind: 'defect',
          body: 'Shaft opening 40 x 60 missing',
          basis: null,
          assigneeUserId: null,
          dueOn: null,
          ...extra,
        },
      ],
    })
    return String(row?.id)
  }

  async function officeDraft(): Promise<string> {
    const { insertDraftPhoto } = await import('@/lib/annotation-photos/repository')
    const draft = await insertDraftPhoto(
      { organizationId: ORG, documentId: ids.document, addedBy: OFFICE, fileId: randomUUID(), contentType: 'image/jpeg', bytes: 1, scan: 'not_required' },
      12
    )
    stored.set(draft.fileId, PHOTO_BYTES.jpeg)
    return draft.id
  }

  async function sendPhoto(photoId: string, annotationId: string): Promise<void> {
    const { attachDraftPhotos } = await import('@/lib/annotation-photos/repository')
    await inOrg(() =>
      attachDraftPhotos(db, { organizationId: ORG, documentId: ids.document, addedBy: OFFICE, photoIds: [photoId], annotationId, replyId: null })
    )
  }

  const entry = (token: string, from = nextClient()) =>
    enter.GET(new Request(`${APP}/api/guest/enter/${token}`, { headers: { 'x-forwarded-for': from } }), {
      params: Promise.resolve({ token }),
    })

  const cookieOf = (response: Response) => response.headers.get('set-cookie') ?? ''

  const asGuest = (path: string, init: RequestInit & { origin?: string | null } = {}) => {
    const { origin = APP, ...rest } = init
    const headers = new Headers(rest.headers)
    headers.set('cookie', state.cookie)
    if (rest.body) headers.set('content-type', 'application/json')
    if (origin) headers.set('origin', origin)
    return new Request(`${APP}${path}`, { ...rest, headers })
  }
  const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) })

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('INTERNAL_API_TOKEN', `guest-spec-${STAMP}-a-long-enough-secret`)
    vi.stubEnv('REDIS_URL', '')
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    office = await import('./office-service')
    annotations = await import('@/lib/annotations/repository')
    reviews = await import('@/lib/drawing-reviews/repository')
    enter = await import('@/app/api/guest/enter/[token]/route')
    session = await import('@/app/api/guest/session/route')
    items = await import('@/app/api/guest/review/items/route')
    item = await import('@/app/api/guest/review/items/[annotationId]/route')
    replies = await import('@/app/api/guest/review/items/[annotationId]/replies/route')
    round = await import('@/app/api/guest/review/route')
    photos = await import('@/app/api/guest/review/photos/route')
    photo = await import('@/app/api/guest/review/photos/[photoId]/route')

    ids.project = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Guests', ${OFFICE}, ${`proj_guest_${STAMP}`}) returning id`)
      )
    )
    ids.document = await document('A-201_Ground_floor.pdf')
    ids.other = await document('A-202_First_floor.pdf')
    ids.review = String(
      await reviews.insertReview({
        organizationId: ORG,
        documentId: ids.document,
        versionId: null,
        dueOn: null,
        note: null,
        startedBy: OFFICE,
        people: [
          { personId: OFFICE, name: 'Miriam Koch', role: 'reviews', label: null, external: false },
          { personId: ANNA, name: 'Anna Berger', role: 'drafts', label: null, external: false },
        ],
      })
    )
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from projects where organization_id = ${ORG}`)
      await db.execute(sql`delete from review_guests where organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
    vi.unstubAllEnvs()
  })

  it('invites someone into the open round and keeps only the hash of their link', async () => {
    const made = await office.inviteGuest(
      officeSession,
      ids.document,
      { name: 'Lena Gruber', email: 'lena@example.test', company: 'TGA Gruber', label: 'MEP', role: 'responds' },
      APP
    )
    expect(made.addedToRound).toBe(true)
    expect(made.url.startsWith(`${APP}/g/`)).toBe(true)
    state.token = made.url.slice(`${APP}/g/`.length)
    ids.guest = made.person.personId
    ids.link = made.link.id
    expect(ids.guest).toMatch(/^guest_/)

    const review = await reviews.findReview(ORG, ids.document)
    expect(review?.people.find((person) => person.personId === ids.guest)).toMatchObject({ role: 'responds', external: true })

    const [stored] = Array.from(
      await inOrg(() =>
        db.execute<{ token_selector: string; token_hash: string }>(
          sql`select token_selector, token_hash from review_guest_links where id = ${ids.link}::uuid`
        )
      )
    )
    expect(stored?.token_hash).toBe(createHash('sha256').update(`guest-link:v1:${state.token}`).digest('hex'))
    expect(JSON.stringify(stored)).not.toContain(state.token.slice(22))

    ids.shared = await mark(ids.document, { sharedWith: [ids.guest], assigneeUserId: ids.guest, title: 'Shaft S3' })
    ids.hidden = await mark(ids.document, { title: SECRET, body: SECRET, assigneeUserId: ANNA })
    ids.elsewhere = await mark(ids.other, { sharedWith: ['*'], body: 'Shared, but on another sheet' })
  })

  it('opens a session scoped to the guest API, and the token leaves the address bar', async () => {
    const response = await entry(state.token)
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('/g')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    const cookie = cookieOf(response)
    expect(cookie).toMatch(/^review_guest=v1\./)
    expect(cookie).toContain('Path=/api/guest')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Strict')
    expect(cookie).toContain('Secure')
    expect(cookie).not.toContain(state.token)
    state.cookie = cookie.split(';')[0] ?? ''

    const who = await session.GET(asGuest('/api/guest/session'))
    expect(who.status).toBe(200)
    expect(await who.json()).toMatchObject({ guest: { id: ids.guest, name: 'Lena Gruber' }, document: { id: ids.document, picture: false } })
  })

  it('refuses a session cookie whose signature was changed', async () => {
    const [name, payload, signature = ''] = state.cookie.split('.')
    const flipped = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`
    const response = await session.GET(new Request(`${APP}/api/guest/session`, { headers: { cookie: `${name}.${payload}.${flipped}` } }))
    expect(response.status).toBe(401)
  })

  it('answers an unknown, a malformed, a revoked and an expired link alike', async () => {
    const made = await office.inviteGuest(officeSession, ids.document, { name: 'Jakob Huber', company: 'Statik Huber', role: 'responds' }, APP)
    const revoked = made.url.slice(`${APP}/g/`.length)
    await office.revokeGuestLink(officeSession, ids.document, made.link.id)

    const { mintLinkToken } = await import('./token')
    const { insertLink } = await import('./repository')
    const old = mintLinkToken()
    const day = 24 * 60 * 60 * 1000
    await insertLink({
      organizationId: ORG,
      guestId: ids.guest,
      documentId: ids.document,
      selector: old.selector,
      hash: old.hash,
      createdBy: OFFICE,
      createdAt: new Date(Date.now() - 3 * day),
      expiresAt: new Date(Date.now() - day),
    })
    const tampered = `${state.token.slice(0, 22)}${'A'.repeat(43)}`

    for (const token of [mintLinkToken().token, 'short', tampered, revoked, old.token]) {
      const response = await entry(token)
      expect(response.status, token).toBe(303)
      expect(response.headers.get('location'), token).toBe('/g?link=closed')
      expect(cookieOf(response), token).toMatch(/^review_guest=;.*Max-Age=0/)
    }
  })

  it('holds one client after five tries in a row', async () => {
    const from = nextClient()
    const statuses: number[] = []
    for (let attempt = 0; attempt < 6; attempt += 1) statuses.push((await entry('x'.repeat(65), from)).status)
    expect(statuses.slice(0, 5)).toEqual([303, 303, 303, 303, 303])
    expect(statuses[5]).toBe(429)
  })

  it('holds a client that writes a new address before its own on every try', async () => {
    const from = nextClient()
    const statuses: number[] = []
    for (let attempt = 0; attempt < 6; attempt += 1) statuses.push((await entry('x'.repeat(65), `198.51.100.${attempt}, ${from}`)).status)
    expect(statuses[5]).toBe(429)
  })

  it('lists what is shared with them and nothing of the office-only item', async () => {
    const response = await items.GET(asGuest('/api/guest/review/items'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { annotations: { id: string }[]; canMeasure: boolean; canMention: boolean }
    expect(body.annotations.map((entry) => entry.id)).toEqual([ids.shared])
    expect(body.canMeasure).toBe(false)
    expect(body.canMention).toBe(false)
    expect(JSON.stringify(body)).not.toContain(SECRET)
    expect(JSON.stringify(body)).not.toContain(ids.hidden)
  })

  it('does not find the office-only item by id, to change, or to answer', async () => {
    const read = await item.GET(asGuest(`/api/guest/review/items/${ids.hidden}`), params({ annotationId: ids.hidden }))
    expect(read.status).toBe(404)
    const patch = await item.PATCH(
      asGuest(`/api/guest/review/items/${ids.hidden}`, { method: 'PATCH', body: JSON.stringify({ done: { how: 'changed' } }) }),
      params({ annotationId: ids.hidden })
    )
    expect(patch.status).toBe(404)
    const reply = await replies.POST(
      asGuest(`/api/guest/review/items/${ids.hidden}/replies`, { method: 'POST', body: JSON.stringify({ body: 'What is this?' }) }),
      params({ annotationId: ids.hidden })
    )
    expect(reply.status).toBe(404)
    for (const response of [read, patch, reply]) expect(await response.text()).not.toContain(SECRET)
  })

  it('does not reach an item of another document, even one shared with every guest', async () => {
    const read = await item.GET(asGuest(`/api/guest/review/items/${ids.elsewhere}`), params({ annotationId: ids.elsewhere }))
    expect(read.status).toBe(404)
    const reply = await replies.POST(
      asGuest(`/api/guest/review/items/${ids.elsewhere}/replies`, { method: 'POST', body: JSON.stringify({ body: 'Hello' }) }),
      params({ annotationId: ids.elsewhere })
    )
    expect(reply.status).toBe(404)
  })

  it('refuses a write without the page’s origin, or from another', async () => {
    for (const origin of [null, 'https://evil.test']) {
      const response = await replies.POST(
        asGuest(`/api/guest/review/items/${ids.shared}/replies`, { method: 'POST', body: JSON.stringify({ body: 'Hi' }), origin }),
        params({ annotationId: ids.shared })
      )
      expect(response.status, String(origin)).toBe(403)
    }
  })

  it('may only mark done what waits on them, and sends nothing else', async () => {
    const reassign = await item.PATCH(
      asGuest(`/api/guest/review/items/${ids.shared}`, { method: 'PATCH', body: JSON.stringify({ assigneeUserId: ANNA }) }),
      params({ annotationId: ids.shared })
    )
    expect(reassign.status).toBe(403)

    const done = await item.PATCH(
      asGuest(`/api/guest/review/items/${ids.shared}`, {
        method: 'PATCH',
        body: JSON.stringify({ done: { how: 'changed', in: 'Detail 7' } }),
      }),
      params({ annotationId: ids.shared })
    )
    expect(done.status).toBe(200)
    const record = await annotations.findDocumentAnnotation(ORG, ids.document, ids.shared)
    expect(record).toMatchObject({ doneBy: ids.guest, doneHow: 'changed', doneIn: 'Detail 7' })
    expect(record?.sentAt).not.toBeNull()
  })

  it('raises an item that goes to the office and is shared with them alone', async () => {
    const response = await items.POST(
      asGuest('/api/guest/review/items', {
        method: 'POST',
        body: JSON.stringify({ page: 1, shape: 'point', x: 0.2, y: 0.3, kind: 'question', body: 'Is the shaft fire rated?' }),
      })
    )
    expect(response.status).toBe(201)
    const { annotation } = (await response.json()) as { annotation: { id: string } }
    const record = await annotations.findDocumentAnnotation(ORG, ids.document, annotation.id)
    expect(record).toMatchObject({ createdBy: ids.guest, assigneeUserId: OFFICE, sharedWith: [ids.guest] })

    const forAnna = await items.POST(
      asGuest('/api/guest/review/items', {
        method: 'POST',
        body: JSON.stringify({ page: 1, shape: 'point', x: 0.2, y: 0.3, kind: 'hint', body: 'For Anna', assigneeUserId: ANNA }),
      })
    )
    expect(forAnna.status).toBe(403)
  })

  it('sends photos with what they raise and answer, and shows them the photos of the items they see', async () => {
    const add = async (): Promise<string> => {
      const form = new FormData()
      form.append('file', new File([PHOTO_BYTES.jpeg as BlobPart], 'shaft.jpg'))
      const request = new Request(`${APP}/api/guest/review/photos`, { method: 'POST', body: form, headers: { cookie: state.cookie, origin: APP } })
      const response = await photos.POST(request)
      expect(response.status).toBe(201)
      return ((await response.json()) as { photo: { id: string } }).photo.id
    }
    const see = (photoId: string) => photo.GET(asGuest(`/api/guest/review/photos/${photoId}?size=thumbnail`), params({ photoId }))

    const [onItem, onReply, unsent] = [await add(), await add(), await add()]
    const raised = await items.POST(
      asGuest('/api/guest/review/items', {
        method: 'POST',
        body: JSON.stringify({ page: 1, shape: 'point', x: 0.2, y: 0.3, kind: 'question', body: 'Is this right?', photoIds: [onItem] }),
      })
    )
    expect(raised.status).toBe(201)
    const { annotation } = (await raised.json()) as { annotation: { id: string; photos: { id: string }[] } }
    expect(annotation.photos.map(({ id }) => id)).toEqual([onItem])

    const answered = await replies.POST(
      asGuest(`/api/guest/review/items/${ids.shared}/replies`, {
        method: 'POST',
        body: JSON.stringify({ body: 'Like this on site', photoIds: [onReply] }),
      }),
      params({ annotationId: ids.shared })
    )
    expect(answered.status).toBe(201)
    const thread = (await answered.json()) as { annotation: { replies: { photos?: { id: string }[] }[] } }
    expect(thread.annotation.replies.at(-1)?.photos?.map(({ id }) => id)).toEqual([onReply])

    const [shown, kept] = [await officeDraft(), await officeDraft()]
    await sendPhoto(shown, ids.shared)
    await sendPhoto(kept, ids.hidden)
    for (const photoId of [onItem, onReply, unsent, shown]) {
      const response = await see(photoId)
      expect(response.status, photoId).toBe(200)
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(PHOTO_BYTES.jpeg)
    }
    expect((await see(kept)).status).toBe(404)

    const remove = (photoId: string) =>
      photo.DELETE(asGuest(`/api/guest/review/photos/${photoId}`, { method: 'DELETE' }), params({ photoId }))
    expect((await remove(shown)).status).toBe(403)
    expect((await remove(unsent)).status).toBe(204)
    expect((await see(unsent)).status).toBe(404)
  })

  it('refuses to send a photo somebody else is still writing with', async () => {
    const response = await replies.POST(
      asGuest(`/api/guest/review/items/${ids.shared}/replies`, { method: 'POST', body: JSON.stringify({ body: 'Mine', photoIds: [await officeDraft()] }) }),
      params({ annotationId: ids.shared })
    )
    expect(response.status).toBe(422)
  })

  it('shows the round with themselves and who holds what they see, never the rest', async () => {
    const response = await round.GET(asGuest('/api/guest/review'))
    expect(response.status).toBe(200)
    const { review } = (await response.json()) as { review: { people: { personId: string }[] } }
    const people = review.people.map((person) => person.personId)
    expect(people).toContain(ids.guest)
    expect(people).not.toContain(ANNA)
  })

  it('ends the session at once when the guest leaves the round', async () => {
    const before = await reviews.findReview(ORG, ids.document)
    const others = (before?.people ?? []).filter((person) => person.personId !== ids.guest)
    await reviews.updateReview({
      organizationId: ORG,
      reviewId: ids.review,
      people: others.map(({ personId, name, role, label, external }) => ({ personId, name, role, label, external })),
      by: OFFICE,
    })
    expect((await session.GET(asGuest('/api/guest/session'))).status).toBe(401)
    expect((await items.GET(asGuest('/api/guest/review/items'))).status).toBe(401)
    await reviews.updateReview({
      organizationId: ORG,
      reviewId: ids.review,
      people: (before?.people ?? []).map(({ personId, name, role, label, external }) => ({ personId, name, role, label, external })),
      by: OFFICE,
    })
    expect((await session.GET(asGuest('/api/guest/session'))).status).toBe(200)
  })

  it('ends the session at once when the office withdraws the link', async () => {
    await office.revokeGuestLink(officeSession, ids.document, ids.link)
    expect((await session.GET(asGuest('/api/guest/session'))).status).toBe(401)
    expect((await items.GET(asGuest('/api/guest/review/items'))).status).toBe(401)
    const again = await entry(state.token)
    expect(again.headers.get('location')).toBe('/g?link=closed')
  })

  it('lists the sheet’s links for the office with their state, never their token', async () => {
    const { links } = await office.listGuestLinks(officeSession, ids.document)
    expect(links.map((link) => link.state).sort()).toEqual(['expired', 'revoked', 'revoked'])
    expect(JSON.stringify(links)).not.toContain(state.token)
  })

  it('labels a guest by a long company name cut to fit, and adds them without touching the rest of the round', async () => {
    const before = await reviews.findReview(ORG, ids.document)
    const company = 'Ingenieurgesellschaft für Haustechnik Schmidt GmbH'
    const made = await office.inviteGuest(officeSession, ids.document, { name: 'Paul Schmidt', company, role: 'responds' }, APP)
    expect(made.addedToRound).toBe(true)
    expect(made.person.label).toBe('Ingenieurgesellschaft für Haustechnik S…')
    const after = await reviews.findReview(ORG, ids.document)
    expect(after?.people.map((person) => person.personId).sort()).toEqual(
      [...(before?.people ?? []).map((person) => person.personId), made.person.personId].sort()
    )
  })

  it('opens a sheet filed in a folder, and moving the folder to the bin ends the session', async () => {
    const folder = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into project_folders (organization_id, project_id, name, path)
          values (${ORG}, ${ids.project}::uuid, 'Plans', ${`/plans-${STAMP}`}) returning id`)
      )
    )
    await inOrg(() => db.execute(sql`update documents set folder_id = ${folder}::uuid where id = ${ids.document}::uuid`))
    const made = await office.inviteGuest(officeSession, ids.document, { name: 'Rosa Weiss', company: 'Weiss Bau', role: 'responds' }, APP)
    const opened = await entry(made.url.slice(`${APP}/g/`.length))
    expect(opened.headers.get('location')).toBe('/g')
    state.cookie = cookieOf(opened).split(';')[0] ?? ''
    expect((await session.GET(asGuest('/api/guest/session'))).status).toBe(200)

    await inOrg(() => db.execute(sql`update project_folders set deleted_at = now(), deleted_by = ${OFFICE} where id = ${folder}::uuid`))
    expect((await session.GET(asGuest('/api/guest/session'))).status).toBe(401)
    await inOrg(() => db.execute(sql`update project_folders set deleted_at = null, deleted_by = null where id = ${folder}::uuid`))
  })

  it('mints no link while review-invites is off, and the links already out can still be listed and ended', async () => {
    const made = await office.inviteGuest(officeSession, ids.document, { name: 'Eva Bauer', company: 'Bauer Bau', role: 'responds' }, APP)
    invites.on = false
    try {
      await expect(office.inviteGuest(officeSession, ids.document, { name: 'Max Eder', role: 'responds' }, APP)).rejects.toMatchObject({
        status: 403,
        feature: 'review-invites',
      })
      const { links } = await office.listGuestLinks(officeSession, ids.document)
      expect(links.find((link) => link.id === made.link.id)?.state).toBe('active')
      await expect(office.revokeGuestLink(officeSession, ids.document, made.link.id)).resolves.toEqual({ revoked: made.link.id })
    } finally {
      invites.on = true
    }
  })

  it('notes nothing once the round is closed', async () => {
    const review = await reviews.findReview(ORG, ids.document)
    await reviews.updateReview({ organizationId: ORG, reviewId: review!.id, by: OFFICE, close: { by: OFFICE, at: new Date() } })
    const note = await import('@/app/api/guest/review/items/note/route')
    const response = await note.POST(
      asGuest('/api/guest/review/items/note', { method: 'POST', body: JSON.stringify({ annotationIds: [ids.shared] }) }),
      params({})
    )
    expect(response.status).toBe(409)
  })
})
