/**
 * @vitest-environment node
 *
 * Topic agreements (migration 0371) against a REAL Postgres, through the restricted runtime role.
 */

import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_agreements_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = 'user_01J0AGREEMENTSPEC000000000'
const LEAD = 'user_01J0AGREEMENTLEAD000000000'
const DAY = 24 * 60 * 60 * 1000

describe.skipIf(!url)('topic agreements against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let topics: typeof import('./repository')
  let repo: typeof import('./agreements-repository')
  let projectId: string
  let beamTopic: string
  let entries: string[] = []

  const inTenant = <T>(run: () => Promise<T>, organizationId = ORG): Promise<T> => withTenant({ organizationId, userId: USER }, run)
  const one = async <T>(query: ReturnType<typeof sql>): Promise<T> => Array.from(await inTenant(() => db.execute(query)))[0] as T
  const scope = (topicId = beamTopic, organizationId = ORG) => ({ organizationId, projectId, topicId })

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    topics = await import('./repository')
    repo = await import('./agreements-repository')
    const project = await one<{ id: string }>(sql`
      INSERT INTO projects (organization_id, name, created_by, collection_name)
      VALUES (${ORG}, 'Lindenstraße 12', ${USER}, ${`coll_agreements_${STAMP}`}) RETURNING id`)
    projectId = String(project.id)
    const markdown = '# Träger DG\n'
    const hash = createHash('sha256').update(markdown).digest('hex')
    const document = await one<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, content_hash, screened_hash)
      VALUES (${ORG}, ${USER}, 'Träger DG.md', gen_random_uuid(), ${`coll_agreements_${STAMP}`}, 'completed', 'project', ${projectId}::uuid, ${hash}, ${hash})
      RETURNING id`)
    const thread = await one<{ id: string }>(sql`
      INSERT INTO mail_threads (organization_id, project_id, document_id, base_subject, locale, created_by, entry_count)
      VALUES (${ORG}, ${projectId}::uuid, ${document.id}::uuid, 'träger dg', 'de', ${USER}, 2) RETURNING id`)
    const texts = ['Wir setzen 3,5 kN/m² an.', 'Wir bestätigen die Erhöhung auf 5,0 kN/m².']
    entries = []
    for (const [index, text] of texts.entries()) {
      const sentAt = new Date(Date.now() - (9 - index * 4) * DAY).toISOString()
      const entry = await one<{ id: string }>(sql`
        INSERT INTO mail_thread_entries (organization_id, project_id, thread_id, source, inbound_mail_id, sent_at, received_at, heading, sender_trust, sender_address, own_text, filed_by, filed_via)
        VALUES (${ORG}, ${projectId}::uuid, ${thread.id}::uuid, 'inbound', gen_random_uuid(), ${sentAt}::timestamptz, ${sentAt}::timestamptz, ${`Mail ${index}`},
                'external_verified', 't.keller@ib-keller.example', ${text}, ${USER}, 'app')
        RETURNING id`)
      entries.push(entry.id)
    }
    const topic = await topics.insertTopic(ORG, projectId, USER, { name: 'Träger DG – Lastannahme', definition: null, tags: [] })
    beamTopic = topic!.id
    await topics.linkEntry({ organizationId: ORG, projectId, topicId: beamTopic }, entries[0]!, USER)
  })

  afterAll(async () => {
    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('finds a mail with its own text only while it is under the topic', async () => {
    expect((await repo.findTopicMail(scope(), [], entries[0]!))?.ownText).toBe('Wir setzen 3,5 kN/m² an.')
    expect(await repo.findTopicMail(scope(), [], entries[1]!)).toBeNull()
    await topics.linkEntry({ organizationId: ORG, projectId, topicId: beamTopic }, entries[1]!, USER)
    expect(await repo.findTopicMail(scope(), [], entries[1]!)).not.toBeNull()
  })

  it('lists the agreed states newest mail first, confirms a proposal once, and keeps a revoked one', async () => {
    const first = (await repo.findTopicMail(scope(), [], entries[0]!))!
    const second = (await repo.findTopicMail(scope(), [], entries[1]!))!
    const early = await repo.insertAgreement(scope(), first, 'IB Keller', 'Wir setzen 3,5 kN/m² an.', USER, true)
    const late = await repo.insertAgreement(scope(), second, 'IB Keller', 'die Erhöhung auf 5,0 kN/m²', USER, false)
    expect(early).toMatchObject({ confirmedBy: USER, mailHeading: 'Mail 0', mailSender: 'IB Keller', mailFolderId: null })
    expect(early.mailSentAt.toISOString()).toBe(first.sentAt.toISOString())
    expect(late.confirmedAt).toBeNull()

    expect((await repo.confirmAgreement(scope(), late.id, USER))?.confirmedBy).toBe(USER)
    expect(await repo.confirmAgreement(scope(), late.id, USER)).toBeNull()
    expect(await repo.revokeAgreement(scope(), late.id, USER, null, false)).toBeNull()
    expect((await repo.revokeAgreement(scope(), late.id, LEAD, 'Statik neu gerechnet', true))?.revokeReason).toBe('Statik neu gerechnet')
    expect(await repo.revokeAgreement(scope(), late.id, LEAD, null, true)).toBeNull()

    const listed = await repo.listAgreements(scope(), [], 10)
    expect(listed.map((row) => [row.mail?.entryId, row.agreement.revokedBy])).toEqual([
      [entries[1], LEAD],
      [entries[0], null],
    ])
    expect(await topics.deleteTopic(ORG, projectId, beamTopic)).toBe('agreed')
    expect(await topics.findTopic(ORG, projectId, beamTopic)).not.toBeNull()
  })

  it('keeps the agreements inside the tenant', async () => {
    const seenByOther = await inTenant(() => db.execute(sql`SELECT id FROM topic_agreements WHERE topic_id = ${beamTopic}::uuid`), OTHER_ORG)
    expect(Array.from(seenByOther)).toHaveLength(0)
    expect(await repo.listAgreements(scope(beamTopic, OTHER_ORG), [], 10)).toHaveLength(0)
    const mail = (await repo.findTopicMail(scope(), [], entries[0]!))!
    await expect(repo.insertAgreement(scope(beamTopic, OTHER_ORG), mail, null, 'fremd', USER, true)).rejects.toThrow()
  })

  it('moves the agreements with the mails they quote when the topic is split, and all of them on a merge', async () => {
    const split = await topics.splitTopic(ORG, projectId, USER, beamTopic, { name: 'Träger DG – Profil', definition: null, tags: [] }, {
      threadIds: [],
      entryIds: [entries[1]!],
    })
    const profile = (split as { id: string }).id
    expect((await repo.listAgreements(scope(profile), [], 10)).map((row) => row.agreement.entryId)).toEqual([entries[1]])
    expect((await repo.listAgreements(scope(), [], 10)).map((row) => row.agreement.entryId)).toEqual([entries[0]])

    await topics.mergeTopics(ORG, projectId, profile, beamTopic)
    expect((await repo.listAgreements(scope(), [], 10)).map((row) => row.agreement.entryId)).toEqual([entries[1], entries[0]])
  })

  it('goes with its project', async () => {
    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE id = ${projectId}::uuid`))
    expect(Array.from(await inTenant(() => db.execute(sql`SELECT id FROM topic_agreements WHERE topic_id = ${beamTopic}::uuid`)))).toHaveLength(0)
  })
})
