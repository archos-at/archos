/**
 * @vitest-environment node
 *
 * The receive side's SQL against a REAL Postgres with migration 0196, through
 * the restricted runtime role (`scripts/rls-test-db.sh`):
 *
 *   bash scripts/rls-test-db.sh --only bff/inbound-mail/repository.integration.spec.ts
 *
 * The unit specs stand the repository in; these prove the statements keep the
 * migration's rules rather than meet a refusal in production: a token resolves
 * across tenants only while it is active and its project live; a reception
 * counts toward the byte caps from its insert; `received` and its job are one
 * transaction, and a second delivery of the same mail is a duplicate at the
 * unique key; a mail is never `waiting` unscanned (the CHECK refuses what the
 * code would never write); a dropped mail is scrubbed; the thread and
 * Message-ID lookups find what the matching ladder asks for and no more; and a
 * held document is never a duplicate or revision candidate.
 */

import { sql } from 'drizzle-orm'
import { fileIdOf } from './__fixtures__/file-ids'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now().toString(36)
const ORG = `org_inbound_repo_${STAMP}`
const OTHER_ORG = `org_inbound_repo_other_${STAMP}`
const USER = 'user_01J0REPOSPEC0000000000000A'
const token = (seed: string) => (STAMP + seed).replace(/[^a-z2-7]/g, 'a').padEnd(12, 'q').slice(-12)

describe('the suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('the E-Mail-Eingang’s receive SQL against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let findFilingWork: typeof import('./filing-repository').findFilingWork
  let projectId: string
  let otherProjectId: string
  let addressId: string
  const activeToken = token('activ')
  const revokedToken = token('revok')

  const inTenant = <T>(run: () => Promise<T>, organizationId = ORG): Promise<T> =>
    withTenant({ organizationId, userId: USER }, run)

  async function one<T>(statement: ReturnType<typeof sql>, organizationId = ORG): Promise<T> {
    const rows = await inTenant(() => db.execute(statement), organizationId)
    return Array.from(rows)[0] as T
  }

  const fileOf = (mailId: string, name = 'raw.eml') => fileIdOf(`${projectId}/mail/${mailId}/${name}`)

  async function reception(mailId: string, bytes = 1000): Promise<void> {
    await inTenant(() =>
      repo.insertReception({
        id: mailId,
        organizationId: ORG,
        projectId,
        addressId,
        envelopeFrom: 'sender@example.org',
        rawSizeBytes: bytes,
        rawFileId: fileOf(mailId),
        receivedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      }),
    )
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    findFilingWork = (await import('./filing-repository')).findFilingWork

    projectId = (
      await one<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Wohnbau Hietzing', ${USER}, ${`coll_inbound_${STAMP}`}) RETURNING id`)
    ).id
    otherProjectId = (
      await one<{ id: string }>(
        sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
            VALUES (${OTHER_ORG}, 'Nachbar', ${USER}, ${`coll_inbound_other_${STAMP}`}) RETURNING id`,
        OTHER_ORG,
      )
    ).id
    addressId = (
      await one<{ id: string }>(sql`
        INSERT INTO inbound_mail_addresses (organization_id, project_id, token, slug, created_by)
        VALUES (${ORG}, ${projectId}::uuid, ${activeToken}, 'wohnbau', ${USER}) RETURNING id`)
    ).id
    await one(
      sql`INSERT INTO inbound_mail_addresses (organization_id, project_id, token, created_by, revoked_at, revoked_by, revoked_reason)
          VALUES (${OTHER_ORG}, ${otherProjectId}::uuid, ${revokedToken}, ${USER}, now(), ${USER}, 'rotated') RETURNING id`,
      OTHER_ORG,
    )
  })

  afterAll(async () => {
    await withPlatformAccess('test cleanup', () =>
      db.execute(sql`DELETE FROM projects WHERE organization_id IN (${ORG}, ${OTHER_ORG})`),
    )
    await withPlatformAccess('test cleanup', () =>
      db.execute(sql`DELETE FROM bff_job_queue WHERE lane IN (${ORG}, ${OTHER_ORG})`),
    )
  })

  describe('the token lookup', () => {
    it('resolves an active token across tenants to ids only, under the platform bypass', async () => {
      const found = await withPlatformAccess('spec', () => repo.findActiveAddressByToken(activeToken))
      expect(found).toEqual({ addressId, organizationId: ORG, projectId })
    })

    it('answers a revoked token, an unknown one and a deleted project’s exactly alike: nothing', async () => {
      expect(await withPlatformAccess('spec', () => repo.findActiveAddressByToken(revokedToken))).toBeNull()
      expect(await withPlatformAccess('spec', () => repo.findActiveAddressByToken('zzzzzzzzzzzz'))).toBeNull()

      const deletedProject = (
        await one<{ id: string }>(sql`
          INSERT INTO projects (organization_id, name, created_by, collection_name, deleted_at)
          VALUES (${ORG}, 'Gelöscht', ${USER}, ${`coll_inbound_deleted_${STAMP}`}, now()) RETURNING id`)
      ).id
      const deletedToken = token('delet')
      await one(sql`INSERT INTO inbound_mail_addresses (organization_id, project_id, token, created_by)
                    VALUES (${ORG}, ${deletedProject}::uuid, ${deletedToken}, ${USER}) RETURNING id`)
      expect(await withPlatformAccess('spec', () => repo.findActiveAddressByToken(deletedToken))).toBeNull()
    })
  })

  describe('a reception', () => {
    it('counts toward the byte caps from its insert, and stops when its object is forgotten', async () => {
      const before = await inTenant(() => repo.stagedBytes(ORG, addressId))
      const mailId = crypto.randomUUID()
      await reception(mailId, 5000)

      const during = await inTenant(() => repo.stagedBytes(ORG, addressId))
      expect(during.address - before.address).toBe(5000)
      expect(during.organization - before.organization).toBe(5000)

      await inTenant(() => repo.forgetReceptionObject(mailId))
      expect(await inTenant(() => repo.stagedBytes(ORG, addressId))).toEqual(before)
    })

    it('becomes received with its job in one transaction, and a second delivery is a duplicate', async () => {
      const first = crypto.randomUUID()
      const second = crypto.randomUUID()
      const deliveryKey = 'f'.repeat(48) + STAMP.padStart(16, '0').slice(-16).replace(/[^0-9a-f]/g, '0')
      await reception(first)
      await reception(second)

      const owner = { organizationId: ORG, projectId, deliveryKey, rawSizeBytes: 1000 }
      expect(await inTenant(() => repo.completeReception({ mailId: first, ...owner }))).toBe('received')
      expect(await inTenant(() => repo.findMailIdByDeliveryKey(addressId, deliveryKey))).toBe(first)
      expect(await inTenant(() => repo.completeReception({ mailId: second, ...owner }))).toBe('duplicate')

      const job = await one<{ kind: string; payload: { mailId: string } } | undefined>(
        sql`SELECT kind, payload FROM bff_job_queue WHERE job_id = ${first}::uuid`,
      )
      expect(job).toMatchObject({ kind: 'inbound_mail_receive', payload: { mailId: first, projectId } })
      expect(await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM bff_job_queue WHERE job_id = ${second}::uuid`)).toEqual({ n: 0 })
      expect((await inTenant(() => repo.findMailForReceive(second)))?.status).toBe('receiving')
    })
  })

  describe('holding a mail', () => {
    async function received(): Promise<string> {
      const mailId = crypto.randomUUID()
      await reception(mailId)
      const deliveryKey = (mailId.replace(/-/g, '') + mailId.replace(/-/g, '')).slice(0, 64)
      await inTenant(() => repo.completeReception({ mailId, organizationId: ORG, projectId, deliveryKey, rawSizeBytes: 1000 }))
      return mailId
    }

    const fields = (mailId: string) =>
      ({
        readFileId: fileOf(mailId, 'read.json'),
        messageId: `m-${mailId}@example.org`,
        inReplyTo: [],
        referenceIds: [],
        threadIndexGuid: null,
        baseSubject: 'statik dach',
        threadMatch: [],
        senderAddress: 'huber@statik.example',
        senderName: 'Huber',
        subject: 'AW: Statik Dach',
        participants: [{ role: 'from' as const, name: 'Huber', address: 'huber@statik.example' }],
        participantDomains: ['statik.example'],
        recipientCount: 1,
        senderTrust: 'external_verified' as const,
        senderClass: 'external' as const,
        expiresAt: new Date(Date.now() + 14 * 86_400_000),
        senderUserId: null,
        senderReason: 'dkim_pass' as const,
        signerDomain: 'statik.example',
        signedHeaders: ['from', 'to', 'subject', 'date', 'message-id'],
        senderFlags: [],
        authenticationResults: 'example.org; dkim=pass header.d=statik.example; dmarc=pass header.from=statik.example',
        automatic: false,
        sentAt: new Date(),
        sentAtHeader: new Date(),
        notStaged: [],
        ignored: {},
      }) satisfies import('./repository').HeldMailFields

    const textPart = (mailId: string) => ({
      organizationId: ORG,
      projectId,
      mailId,
      position: 0,
      kind: 'message' as const,
      contentType: 'text/plain; charset=utf-8',
      sizeBytes: 5,
      sha256: 'a'.repeat(64),
      scanStatus: 'not_applicable' as const,
    })

    it('refuses to hold a mail whose raw message was not scanned (the database, not the code)', async () => {
      const mailId = await received()
      await expect(inTenant(() => repo.holdMail(mailId, fields(mailId), [textPart(mailId)]))).rejects.toThrow()
      expect((await inTenant(() => repo.findMailForReceive(mailId)))?.status).toBe('received')
    })

    it('holds a scanned mail with its parts, once', async () => {
      const mailId = await received()
      await inTenant(() => repo.recordRawScan(mailId, { status: 'clean', engine: 'ClamAV 1.5.4/28157', signature: null, scannedAt: new Date() }))
      const attachment = {
        ...textPart(mailId),
        position: 1,
        kind: 'attachment' as const,
        filename: 'S-101.pdf',
        contentType: 'application/pdf',
        fileId: fileOf(mailId, '1'),
        scanStatus: 'clean' as const,
        scanEngine: 'ClamAV 1.5.4/28157',
        scannedAt: new Date(),
        riskFlags: ['name_stop' as const],
        nameStopTerms: ['Honorar'],
      }

      expect(await inTenant(() => repo.holdMail(mailId, fields(mailId), [textPart(mailId), attachment]))).toBe(true)
      expect(await inTenant(() => repo.holdMail(mailId, fields(mailId), [textPart(mailId)]))).toBe(false)

      const held = await inTenant(() => repo.findMailForReceive(mailId))
      expect(held).toMatchObject({ status: 'waiting', rawScanStatus: 'clean', rawScanAttempts: 1, senderTrust: 'external_verified' })
      expect(await inTenant(() => repo.findPartSummaries(mailId))).toEqual([
        { kind: 'message', riskFlags: [], contentFindings: [] },
        { kind: 'attachment', riskFlags: ['name_stop'], contentFindings: [] },
      ])
      await inTenant(() => repo.markNotified(mailId))
      expect((await inTenant(() => repo.findMailForReceive(mailId)))?.notifiedAt).not.toBeNull()
    })

    it('counts a project’s waiting mails, as its Postfach row says them, and no other project’s', async () => {
      const { waitingMailCounts } = await import('./notice-repository')
      const before = (await inTenant(() => waitingMailCounts([projectId]))).get(projectId) ?? 0
      const mailId = await received()
      await inTenant(() => repo.recordRawScan(mailId, { status: 'clean', engine: 'ClamAV 1.5.4/28157', signature: null, scannedAt: new Date() }))
      await inTenant(() => repo.holdMail(mailId, fields(mailId), [textPart(mailId)]))

      const counts = await inTenant(() => waitingMailCounts([projectId, otherProjectId]))
      expect(counts.get(projectId)).toBe(before + 1)
      expect(counts.has(otherProjectId)).toBe(false)
    })

    it('holds an outsider’s mail that claims a member’s name, and refuses the claim on a member’s own address (the database)', async () => {
      const claimed = await received()
      await inTenant(() => repo.recordRawScan(claimed, { status: 'clean', engine: 'ClamAV 1.5.4/28157', signature: null, scannedAt: new Date() }))
      expect(await inTenant(() => repo.holdMail(claimed, { ...fields(claimed), senderFlags: ['claims_member_name'] }, [textPart(claimed)]))).toBe(true)
      expect((await inTenant(() => repo.findMailForReceive(claimed)))?.senderFlags).toEqual(['claims_member_name'])

      const own = await received()
      await inTenant(() => repo.recordRawScan(own, { status: 'clean', engine: 'ClamAV 1.5.4/28157', signature: null, scannedAt: new Date() }))
      const member = { ...fields(own), senderTrust: 'member_unverified' as const, senderClass: 'office_member' as const, senderUserId: USER, senderReason: 'dkim_none' as const, senderFlags: ['claims_member_name' as const] }
      await expect(inTenant(() => repo.holdMail(own, member, [textPart(own)]))).rejects.toSatisfy((error: unknown) => {
        const cause = (error as { cause?: { constraint_name?: string } }).cause
        return cause?.constraint_name === 'inbound_mails_member_name_claim_external'
      })
    })

    it('drops an automatic mail scrubbed, its raw key kept only under a deferred erasure', async () => {
      const erased = await received()
      expect(await inTenant(() => repo.dropMail(erased, { reason: 'auto_reply', erasureDeferred: false }))).toBe(true)
      expect(await inTenant(() => repo.findMailForReceive(erased))).toMatchObject({
        status: 'dropped',
        droppedReason: 'auto_reply',
        rawFileId: null,
        envelopeFrom: null,
      })

      const deferred = await received()
      await inTenant(() => repo.dropMail(deferred, { reason: 'delivery_report', erasureDeferred: true }))
      const row = await inTenant(() => repo.findMailForReceive(deferred))
      expect(row).toMatchObject({ status: 'dropped', rawFileId: fileOf(deferred) })
      expect(row?.erasureDeferredAt).not.toBeNull()
    })
  })

  describe('what the matching ladder and the parts are told', () => {
    let threadId: string
    let entryId: string
    let documentId: string

    beforeAll(async () => {
      documentId = (
        await one<{ id: string }>(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
                                 content_hash, screened_hash, screening_outcome)
          VALUES (${ORG}, ${USER}, 'S-101_B.pdf', gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'completed', 'project',
                  ${projectId}::uuid, ${'b'.repeat(64)}, ${'b'.repeat(64)}, 'clean') RETURNING id`)
      ).id
      await one(sql`
        INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, content_hash)
        VALUES (${ORG}, ${USER}, 'Gehalten.pdf', gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'quarantined', 'project',
                ${projectId}::uuid, ${'c'.repeat(64)}) RETURNING id`)
      threadId = (
        await one<{ id: string }>(sql`
          INSERT INTO mail_threads (organization_id, project_id, document_id, base_subject, participant_domains, locale, created_by, last_entry_at)
          VALUES (${ORG}, ${projectId}::uuid, ${documentId}::uuid, 'statik dach', '{statik.example}', 'de', ${USER}, now()) RETURNING id`)
      ).id
      entryId = (
        await one<{ id: string }>(sql`
          INSERT INTO mail_thread_entries (organization_id, project_id, thread_id, source, inbound_mail_id, message_id, sent_at, received_at,
                                           heading, sender_trust, sender_address, participants, own_text, filed_by, filed_via)
          VALUES (${ORG}, ${projectId}::uuid, ${threadId}::uuid, 'inbound', gen_random_uuid(), 'm1@statik.example', now(), now(),
                  '21.10.2026 09:00 · Huber (statik.example)', 'external_verified', 'huber@statik.example',
                  '[{"role":"to","name":null,"address":"Planung@Buero.example"}]'::jsonb, 'Die Bewehrung passt.', ${USER}, 'app') RETURNING id`)
      ).id
      await one(sql`
        INSERT INTO mail_thread_message_ids (organization_id, project_id, thread_id, message_id, state, entry_id) VALUES
          (${ORG}, ${projectId}::uuid, ${threadId}::uuid, 'm1@statik.example', 'received', ${entryId}::uuid),
          (${ORG}, ${projectId}::uuid, ${threadId}::uuid, 'm0@statik.example', 'referenced', ${entryId}::uuid)
        RETURNING id`)
      await one(sql`
        INSERT INTO mail_thread_follows (organization_id, project_id, thread_id, user_id, expires_at)
        VALUES (${ORG}, ${projectId}::uuid, ${threadId}::uuid, ${USER}, now() + interval '60 days') RETURNING id`)
    })

    it('finds a thread by a cited id, its GUID or its subject, with only what the mail shares', async () => {
      const [byReference] = await inTenant(() =>
        repo.findThreadCandidates(projectId, {
          messageIds: ['m1@statik.example', 'unrelated@x'],
          threadIndexGuid: null,
          baseSubject: 'anderes thema',
          participants: ['planung@buero.example', 'someone@else.example'],
        }),
      )
      expect(byReference).toMatchObject({
        threadId,
        baseSubject: 'statik dach',
        receivedIds: ['m1@statik.example'],
        referencedIds: [],
        participants: ['planung@buero.example'],
      })

      const bySubject = await inTenant(() =>
        repo.findThreadCandidates(projectId, { messageIds: [], threadIndexGuid: null, baseSubject: 'statik dach', participants: [] }),
      )
      expect(bySubject.map((candidate) => candidate.threadId)).toEqual([threadId])
      const none = await inTenant(() =>
        repo.findThreadCandidates(projectId, { messageIds: [], threadIndexGuid: null, baseSubject: '', participants: [] }),
      )
      expect(none).toEqual([])
    })

    it('keeps the thread a reply cites among its candidates, however many newer threads share its subject', async () => {
      await one(sql`
        WITH docs AS (
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
          SELECT ${ORG}, ${USER}, 'Crowd ' || n || '.md', gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'completed', 'project', ${projectId}::uuid
            FROM generate_series(1, 60) AS n
          RETURNING id)
        INSERT INTO mail_threads (organization_id, project_id, document_id, base_subject, locale, created_by, last_entry_at)
        SELECT ${ORG}, ${projectId}::uuid, id, 'statik dach', 'de', ${USER}, now() + interval '1 day' FROM docs
        RETURNING id`)
      const guided = (
        await one<{ id: string }>(sql`
          WITH doc AS (
            INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
            VALUES (${ORG}, ${USER}, 'Guided.md', gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'completed', 'project', ${projectId}::uuid)
            RETURNING id)
          INSERT INTO mail_threads (organization_id, project_id, document_id, base_subject, thread_index_guid, locale, created_by, last_entry_at)
          SELECT ${ORG}, ${projectId}::uuid, id, 'statik dach', '6f1d2c3b-4a5e-4f60-8172-839405a6b7c8', 'de', ${USER}, now() - interval '30 days' FROM doc
          RETURNING id`)
      ).id

      const byReply = await inTenant(() =>
        repo.findThreadCandidates(projectId, {
          messageIds: ['m1@statik.example'],
          threadIndexGuid: '6f1d2c3b-4a5e-4f60-8172-839405a6b7c8',
          baseSubject: 'statik dach',
          participants: [],
        }),
      )
      expect(byReply).toHaveLength(50)
      expect(byReply.slice(0, 2).map((candidate) => candidate.threadId).sort()).toEqual([threadId, guided].sort())
    })

    it('finds the filed messages of a Message-ID with the hash of their own text', async () => {
      const [filed] = await inTenant(() => repo.findFiledMessages(projectId, 'm1@statik.example'))
      const { createHash } = await import('node:crypto')
      expect(filed).toEqual({
        entryId,
        threadId,
        source: 'inbound',
        ownTextSha256: createHash('sha256').update('Die Bewehrung passt.').digest('hex'),
      })
      expect(await inTenant(() => repo.findFiledMessages(projectId, 'm0@statik.example'))).toEqual([])
    })

    it('names a screened duplicate and namesake by id, and never a held document', async () => {
      expect(await inTenant(() => repo.findScreenedDuplicates(projectId, ['b'.repeat(64), 'c'.repeat(64)]))).toEqual(
        new Map([['b'.repeat(64), documentId]]),
      )
      expect(await inTenant(() => repo.findScreenedRevisionCandidates(projectId, ['S-101_B.pdf', 'Gehalten.pdf']))).toEqual(
        new Map([['S-101_B.pdf', documentId]]),
      )
    })

    it('names the same plan number’s latest earlier index as a revision candidate, newest version first, screened and unmistakable only', async () => {
      const screened = async (filename: string, created: string, versionAt: string | null, seed: string): Promise<string> => {
        const { id } = await one<{ id: string }>(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
                                 content_hash, screened_hash, screening_outcome, created_at)
          VALUES (${ORG}, ${USER}, ${filename}, gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'completed', 'project',
                  ${projectId}::uuid, ${seed.padEnd(64, '0')}, ${seed.padEnd(64, '0')}, 'clean', now() - ${created}::interval) RETURNING id`)
        if (versionAt) {
          await one(sql`
            INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, file_id, created_by, created_at)
            VALUES (${ORG}, ${id}::uuid, ${projectId}::uuid, 1, 'superseded', gen_random_uuid(), ${USER}, now() - ${versionAt}::interval)
            RETURNING id`)
        }
        return id
      }
      const b = await screened('TW-7_B.pdf', '5 days', '5 days', 'd1')
      const newestC = await screened('TW-7_C.pdf', '3 days', '1 hour', 'd2')
      await screened('TW-7-C.pdf', '1 day', '1 day', 'd3')
      await screened('TW-7 Index C.pdf', '1 day', '10 minutes', 'd8')
      const e = await screened('TW-7_E.pdf', '4 days', '4 days', 'd4')
      await screened('TW-7_D.dwg', '1 day', '1 day', 'd5')
      await screened('TW-70_C.pdf', '1 day', '1 day', 'd6')
      const { id: heldFolderId } = await one<{ id: string }>(sql`
        INSERT INTO project_folders (organization_id, project_id, name, path)
        VALUES (${ORG}, ${projectId}::uuid, 'Eingang', 'Eingang') RETURNING id`)
      await one(sql`
        INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, folder_id, content_hash)
        VALUES (${ORG}, ${USER}, 'tw-7_c.pdf', gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'quarantined', 'project',
                ${projectId}::uuid, ${heldFolderId}::uuid, ${'d7'.padEnd(64, '0')}) RETURNING id`)

      const found = await inTenant(() =>
        repo.findScreenedRevisionCandidates(projectId, ['TW-7_D.pdf', 'TW-7_B.pdf', 'TW-7_A.pdf', 'TW-7_F.pdf', 'Brief.pdf']),
      )
      expect(found).toEqual(
        new Map([
          ['TW-7_D.pdf', newestC],
          ['TW-7_B.pdf', b],
          ['TW-7_F.pdf', e],
        ]),
      )
    })

    it('reads every document a page of mails names, however many there are', async () => {
      const inserted = await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
          SELECT ${ORG}, ${USER}, 'Seite ' || n || '.pdf', gen_random_uuid(), ${`coll_inbound_${STAMP}`}, 'completed', 'project', ${projectId}::uuid
            FROM generate_series(1, 250) AS n
          RETURNING id`),
      )
      const ids = Array.from(inserted, (row) => row.id)
      const found = await inTenant(() => repo.findCandidateDocuments(projectId, ids))
      expect(found.map((document) => document.documentId).sort()).toEqual([...ids].sort())
    })

    it('reads a thread’s follows for the follow check, and nothing of another project', async () => {
      const asked = ['Huber@Statik.example', 'planung@buero.example', 'fremd@statik.example']
      const context = await inTenant(() => repo.findThreadFollowContext(projectId, threadId, asked))
      expect(context).toMatchObject({ threadId, participantDomains: ['statik.example'] })
      expect([...(context?.participantAddresses ?? [])].sort()).toEqual(['huber@statik.example', 'planung@buero.example'])
      expect(context?.follows).toHaveLength(1)
      expect(context?.follows[0]).toMatchObject({ userId: USER, endedAt: null })
      expect(await inTenant(() => repo.findThreadFollowContext(otherProjectId, threadId, asked))).toBeNull()
    })
  })

  describe('the review: the address, decisions, dismissal and restore (D8)', () => {
    const PERSON = USER
    const OTHER_PERSON = 'user_01J0REPOSPEC0000000000000B'
    const etag = (mail: { updatedAt: Date }, parts: ReadonlyArray<{ id: string; state: string }>) =>
      `${new Date(mail.updatedAt).toISOString()}|${parts.map((part) => `${part.id}:${part.state}`).join(',')}`
    const actor = { decidedBy: PERSON, via: 'app' as const, proposalId: null }

    async function heldMail(): Promise<{ mailId: string; textId: string; fileId: string }> {
      const mailId = crypto.randomUUID()
      await reception(mailId)
      const deliveryKey = (mailId.replace(/-/g, '') + mailId.replace(/-/g, '')).slice(0, 64)
      await inTenant(() => repo.completeReception({ mailId, organizationId: ORG, projectId, deliveryKey, rawSizeBytes: 1000 }))
      await inTenant(() => repo.recordRawScan(mailId, { status: 'clean', engine: 'ClamAV 1.5.4/28157', signature: null, scannedAt: new Date() }))
      const base = { organizationId: ORG, projectId, mailId, contentType: 'text/plain', sizeBytes: 5, sha256: 'a'.repeat(64) }
      await inTenant(() =>
        repo.holdMail(
          mailId,
          {
            readFileId: fileOf(mailId, 'read.json'),
            messageId: `<m-${mailId}@example.org>`,
            inReplyTo: [],
            referenceIds: [],
            threadIndexGuid: null,
            baseSubject: 'statik dach',
            threadMatch: [],
            senderAddress: 'huber@statik.example',
            senderName: 'Huber',
            subject: 'AW: Statik Dach',
            participants: [],
            participantDomains: ['statik.example'],
            recipientCount: 1,
            senderTrust: 'external_verified',
            senderClass: 'external',
            expiresAt: new Date(Date.now() + 14 * 86_400_000),
            senderUserId: null,
            senderReason: 'dkim_pass',
            signerDomain: 'statik.example',
            signedHeaders: ['from', 'subject', 'date', 'message-id'],
            senderFlags: [],
            authenticationResults: null,
            automatic: false,
            sentAt: new Date(),
            sentAtHeader: new Date(),
            notStaged: [],
            ignored: {},
          },
          [
            { ...base, position: 0, kind: 'message', scanStatus: 'not_applicable' },
            {
              ...base,
              position: 1,
              kind: 'attachment',
              filename: 'S-101.pdf',
              contentType: 'application/pdf',
              fileId: fileOf(mailId, '1'),
              scanStatus: 'clean',
              scanEngine: 'ClamAV 1.5.4/28157',
              scannedAt: new Date(),
            },
          ],
        ),
      )
      const parts = await inTenant(() => repo.findMailParts([mailId]))
      return { mailId, textId: parts[0]!.id, fileId: parts[1]!.id }
    }

    async function currentEtag(mailId: string): Promise<string> {
      const mail = await inTenant(() => repo.findProjectMail(projectId, mailId))
      return etag(mail!, await inTenant(() => repo.findMailParts([mailId])))
    }

    const fileRow = (mailId: string, partId: string, overrides: Record<string, unknown> = {}) => ({
      id: crypto.randomUUID(),
      organizationId: ORG,
      projectId,
      mailId,
      partId,
      action: 'file' as const,
      decidedBy: PERSON,
      via: 'app' as const,
      proposalId: null,
      folderId: null,
      folderPath: 'Tragwerk',
      fileName: 'S-101.pdf',
      ...overrides,
    })

    it('gives a project one active address, and replacing it revokes the old one and ends the project’s follows', async () => {
      const own = (await one<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Adressprojekt', ${USER}, ${`coll_inbound_addr_${STAMP}`}) RETURNING id`)).id
      const first = await inTenant(() => repo.insertAddress({ organizationId: ORG, projectId: own, token: token('first'), slug: 'haus', createdBy: PERSON }))
      expect(first.ok).toBe(true)
      expect(await inTenant(() => repo.insertAddress({ organizationId: ORG, projectId: own, token: token('secnd'), slug: 'haus', createdBy: PERSON }))).toEqual({
        ok: false,
        conflict: 'active',
      })
      const thread = (await one<{ id: string }>(sql`
        INSERT INTO mail_threads (organization_id, project_id, base_subject, locale, created_by)
        VALUES (${ORG}, ${own}::uuid, 'statik', 'de', ${PERSON}) RETURNING id`)).id
      await one(sql`
        INSERT INTO mail_thread_follows (organization_id, project_id, thread_id, user_id, expires_at)
        VALUES (${ORG}, ${own}::uuid, ${thread}::uuid, ${OTHER_PERSON}, now() + interval '60 days') RETURNING id`)
      expect((await inTenant(() => repo.setForwardedFrom(own, ['projekt-haus@buero.at'])))?.forwardedFrom).toEqual(['projekt-haus@buero.at'])

      const replaced = await inTenant(() => repo.replaceAddress({ organizationId: ORG, projectId: own, token: token('third'), slug: 'haus', createdBy: PERSON }))
      expect(replaced.ok && replaced.value.row.forwardedFrom).toEqual(['projekt-haus@buero.at'])
      expect(await inTenant(() => repo.findForwardedFrom(replaced.ok ? replaced.value.row.id : ''))).toEqual(['projekt-haus@buero.at'])
      expect(replaced.ok && replaced.value.previousAddressId).toBe(first.ok ? first.value.id : null)
      expect(replaced.ok && replaced.value.followsEnded).toEqual([expect.objectContaining({ threadId: thread, userId: OTHER_PERSON })])
      expect(await one(sql`SELECT revoked_reason, revoked_by FROM inbound_mail_addresses WHERE id = ${first.ok ? first.value.id : ''}::uuid`)).toEqual({
        revoked_reason: 'rotated',
        revoked_by: PERSON,
      })
      expect(await one(sql`SELECT ended_reason, ended_by FROM mail_thread_follows WHERE thread_id = ${thread}::uuid`)).toEqual({
        ended_reason: 'address_rotated',
        ended_by: PERSON,
      })
      expect(await inTenant(() => repo.switchOffAddress(own, PERSON))).toMatchObject({ followsEnded: [] })
      expect(await inTenant(() => repo.findActiveAddress(own))).toBeNull()
      expect(await inTenant(() => repo.switchOffAddress(own, PERSON))).toBeNull()
    })

    it('writes a decision with its claim, dismisses the rest and queues the job, all at once', async () => {
      const { mailId, textId, fileId } = await heldMail()
      const jobId = crypto.randomUUID()
      const written = await inTenant(() =>
        repo.writeMailDecisions([{ mailId, ifMatch: 'x', files: [fileRow(mailId, fileId)] }], actor, () => 'x', new Date(Date.now() + 300_000), {
          jobId,
          organizationId: ORG,
          payload: { projectId, mailIds: [mailId], requester: { userId: PERSON } },
        }),
      )
      expect(written.decisions.map((row) => [row.partId, row.action])).toEqual([
        [fileId, 'file'],
        [textId, 'dismiss'],
      ])
      const parts = await inTenant(() => repo.findMailParts([mailId]))
      expect(parts.map((part) => part.state)).toEqual(['dismissed', 'filing'])
      expect(parts[1]?.decisionId).toBe(written.decisions[0]?.id)
      expect(await one(sql`SELECT kind FROM bff_job_queue WHERE job_id = ${jobId}::uuid`)).toEqual({ kind: 'inbound_mail_file' })

      const listed = await inTenant(() => repo.listProjectMails(projectId, { status: 'waiting', limit: 50 }, null))
      expect(listed.map((row) => row.mail.id)).toContain(mailId)
    })

    it('lets exactly one of two decisions on the same mail win (compare-and-set)', async () => {
      const { mailId, fileId } = await heldMail()
      const ifMatch = await currentEtag(mailId)
      const attempt = () =>
        inTenant(() => repo.writeMailDecisions([{ mailId, ifMatch, files: [fileRow(mailId, fileId)] }], actor, etag, new Date(Date.now() + 300_000), null))
      const results = await Promise.allSettled([attempt(), attempt()])
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      const [refused] = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      expect(refused?.reason).toBeInstanceOf(repo.MailChangedError)
      expect(await one(sql`SELECT count(*)::int AS n FROM inbound_mail_decisions WHERE mail_id = ${mailId}::uuid AND action = 'file'`)).toEqual({ n: 1 })
    })

    it('refuses an agent’s card carrying an acknowledgement, in the database (RT-S5)', async () => {
      const { mailId, fileId } = await heldMail()
      const card = { decidedBy: PERSON, via: 'agent_proposal' as const, proposalId: crypto.randomUUID() }
      await expect(
        inTenant(() =>
          repo.writeMailDecisions(
            [{ mailId, ifMatch: 'x', files: [fileRow(mailId, fileId, { via: 'agent_proposal', proposalId: card.proposalId, acknowledgedRisk: true })] }],
            card,
            () => 'x',
            new Date(Date.now() + 300_000),
            null,
          ),
        ),
      ).rejects.toSatisfy((error: unknown) => {
        const cause = (error as { cause?: { constraint_name?: string } }).cause
        return cause?.constraint_name === 'inbound_mail_decisions_agent_cards_file_clean'
      })
      expect((await inTenant(() => repo.findMailParts([mailId]))).map((part) => part.state)).toEqual(['waiting', 'waiting'])
    })

    it('counts the waiting mails per project as the waiting list lists them, and none of another organization', async () => {
      const { waitingMailCounts } = await import('./notice-repository')
      const { mailId } = await heldMail()
      const listed = await inTenant(() => repo.listProjectMails(projectId, { status: 'waiting', limit: 50 }, null))
      const counts = await inTenant(() => waitingMailCounts([projectId, otherProjectId]))
      expect(counts.get(projectId)).toBe(listed.length)
      expect(counts.has(otherProjectId)).toBe(false)
      await inTenant(() => repo.dismissMails(projectId, [mailId], actor))
      expect((await inTenant(() => waitingMailCounts([projectId]))).get(projectId)).toBe(listed.length - 1)
    })

    it('counts a mail being filed as waiting in the inbox row as in the Postfach and the list: one definition', async () => {
      const { waitingMailCounts } = await import('./notice-repository')
      const { mailId, fileId } = await heldMail()
      await inTenant(() =>
        repo.writeMailDecisions([{ mailId, ifMatch: 'x', files: [fileRow(mailId, fileId)] }], actor, () => 'x', new Date(Date.now() + 300_000), null),
      )
      const listed = await inTenant(() => repo.listProjectMails(projectId, { status: 'waiting', limit: 50 }, null))
      expect(listed.map((row) => row.mail.id)).toContain(mailId)
      expect((await inTenant(() => waitingMailCounts([projectId]))).get(projectId)).toBe(listed.length)
    })

    it('locks the mails of one decision in id order, whatever order the request named them in', async () => {
      const [low, high] = [await heldMail(), await heldMail()].sort((a, b) => (a.mailId < b.mailId ? -1 : 1))
      const written = await inTenant(() =>
        repo.writeMailDecisions(
          [high!, low!].map((mail) => ({ mailId: mail.mailId, ifMatch: 'x', files: [fileRow(mail.mailId, mail.fileId)] })),
          actor,
          () => 'x',
          new Date(Date.now() + 300_000),
          null,
        ),
      )
      expect([...new Set(written.decisions.map((row) => row.mailId))]).toEqual([low!.mailId, high!.mailId])
      const [first, second] = [await heldMail(), await heldMail()].sort((a, b) => (a.mailId < b.mailId ? -1 : 1))
      const dismissed = await inTenant(() => repo.dismissMails(projectId, [second!.mailId, first!.mailId], actor))
      expect([...new Set(dismissed.decisions.map((row) => row.mailId))]).toEqual([first!.mailId, second!.mailId])
    })

    it('hands the filing job its mails in the order they were written, whatever order the request named them in', async () => {
      const newer = await heldMail()
      const older = await heldMail()
      await one(sql`UPDATE inbound_mails SET sent_at = now() - interval '2 days' WHERE id = ${older.mailId}::uuid RETURNING id`)
      await one(sql`UPDATE inbound_mails SET sent_at = now() - interval '1 day' WHERE id = ${newer.mailId}::uuid RETURNING id`)
      const work = await inTenant(() => findFilingWork(projectId, [newer.mailId, older.mailId]))
      expect(work.map((entry) => entry.mail.id)).toEqual([older.mailId, newer.mailId])
    })

    it('dismisses a mail whose filing failed', async () => {
      const { mailId, fileId } = await heldMail()
      await one(sql`UPDATE inbound_mail_parts SET last_failure = 'unavailable' WHERE id = ${fileId}::uuid RETURNING id`)

      const dismissed = await inTenant(() => repo.dismissMails(projectId, [mailId], actor))

      expect(dismissed.decisions.map((row) => row.action)).toEqual(['dismiss', 'dismiss'])
      const parts = await inTenant(() => repo.findMailParts([mailId]))
      expect(parts.map((part) => [part.state, part.lastFailure])).toEqual([['dismissed', null], ['dismissed', null]])
    })

    it('dismisses and restores within the window, each act a decision, and a second restore finds nothing', async () => {
      const { mailId } = await heldMail()
      await one(sql`UPDATE inbound_mails SET expiring_notified_at = now() WHERE id = ${mailId}::uuid RETURNING id`)
      const dismissed = await inTenant(() => repo.dismissMails(projectId, [mailId], actor))
      expect(dismissed.decisions.map((row) => row.action)).toEqual(['dismiss', 'dismiss'])
      expect(await inTenant(() => repo.hasOpenParts(mailId))).toBe(false)
      expect(await inTenant(() => repo.dismissMails(projectId, [mailId], actor))).toEqual({ decisions: [] })
      const handled = await inTenant(() => repo.listProjectMails(projectId, { status: 'handled', outcome: 'dismissed', limit: 50 }, null))
      expect(handled.map((row) => row.mail.id)).toContain(mailId)

      const later = new Date(Date.now() + 7 * 86_400_000)
      const restored = await inTenant(() => repo.restoreMailParts(projectId, mailId, actor, new Date(Date.now() - 7 * 86_400_000), later))
      expect(restored.decisions.map((row) => row.action)).toEqual(['restore', 'restore'])
      expect((await inTenant(() => repo.findMailParts([mailId]))).map((part) => part.state)).toEqual(['waiting', 'waiting'])
      expect(await one(sql`SELECT expiring_notified_at FROM inbound_mails WHERE id = ${mailId}::uuid`)).toEqual({ expiring_notified_at: null })
      expect(await inTenant(() => repo.restoreMailParts(projectId, mailId, actor, new Date(0), later))).toEqual({ decisions: [] })

      await inTenant(() => repo.markDecisionsAudited(restored.decisions.map((row) => row.id)))
      expect(await one(sql`SELECT count(*)::int AS n FROM inbound_mail_decisions WHERE mail_id = ${mailId}::uuid AND audited_at IS NOT NULL`)).toEqual({ n: 2 })
    })
  })
})
