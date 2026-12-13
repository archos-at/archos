/**
 * @vitest-environment node
 *
 * Project topics (migration 0324) against a REAL Postgres, through the
 * restricted runtime role: tenancy, a thread's later mails counting for its
 * topic, merging and splitting in one transaction, and the links going with
 * their thread.
 */

import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_topics_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = 'user_01J0TOPICSSPEC000000000000'
const DAY = 24 * 60 * 60 * 1000

describe.skipIf(!url)('project topics against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let repo: typeof import('./repository')
  let projectId: string
  const threads: Record<'structural' | 'authority', { id: string; entries: string[] }> = {
    structural: { id: '', entries: [] },
    authority: { id: '', entries: [] },
  }

  const inTenant = <T>(run: () => Promise<T>, organizationId = ORG): Promise<T> => withTenant({ organizationId, userId: USER }, run)
  const one = async <T>(query: ReturnType<typeof sql>): Promise<T> => Array.from(await inTenant(() => db.execute(query)))[0] as T

  async function thread(name: string, subject: string, sentDaysAgo: readonly number[]): Promise<{ id: string; entries: string[] }> {
    const markdown = `# ${name}\n`
    const hash = createHash('sha256').update(markdown).digest('hex')
    const { id: documentId } = await one<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, content_hash, screened_hash)
      VALUES (${ORG}, ${USER}, ${`${name}.md`}, gen_random_uuid(), ${`coll_topics_${STAMP}`}, 'completed', 'project', ${projectId}::uuid, ${hash}, ${hash})
      RETURNING id`)
    const { id } = await one<{ id: string }>(sql`
      INSERT INTO mail_threads (organization_id, project_id, document_id, base_subject, locale, created_by, entry_count)
      VALUES (${ORG}, ${projectId}::uuid, ${documentId}::uuid, ${subject}, 'de', ${USER}, ${sentDaysAgo.length}) RETURNING id`)
    const entries: string[] = []
    for (const [index, days] of sentDaysAgo.entries()) {
      const sentAt = new Date(Date.now() - days * DAY).toISOString()
      const entry = await one<{ id: string }>(sql`
        INSERT INTO mail_thread_entries (organization_id, project_id, thread_id, source, inbound_mail_id, sent_at, received_at, heading, sender_trust, sender_address, filed_by, filed_via)
        VALUES (${ORG}, ${projectId}::uuid, ${id}::uuid, 'inbound', gen_random_uuid(), ${sentAt}::timestamptz, ${sentAt}::timestamptz, ${`${subject} ${index}`},
                'external_verified', 't.keller@ib-keller.example', ${USER}, 'app')
        RETURNING id`)
      entries.push(entry.id)
    }
    return { id, entries }
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    const created = await one<{ id: string }>(sql`
      INSERT INTO projects (organization_id, name, created_by, collection_name)
      VALUES (${ORG}, 'Lindenstraße 12', ${USER}, ${`coll_topics_${STAMP}`}) RETURNING id`)
    projectId = String(created.id)
    threads.structural = await thread('Träger DG', 'träger dg', [9, 5])
    threads.authority = await thread('Stellplätze', 'stellplätze', [7, 2])
  })

  afterAll(async () => {
    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  const target = (topicId: string) => ({ organizationId: ORG, projectId, topicId })

  it('lists a thread’s mails and a single mail of another thread under the topic, newest first', async () => {
    const loadTopic = await repo.insertTopic(ORG, projectId, USER, { name: 'Träger DG – Lastannahme', definition: null, tags: ['DG'] })
    expect(loadTopic).not.toBeNull()
    await repo.linkThread(target(loadTopic!.id), threads.structural.id, USER)
    await repo.linkThread(target(loadTopic!.id), threads.structural.id, USER)
    await repo.linkEntry(target(loadTopic!.id), threads.authority.entries[1]!, USER)

    const mails = await repo.findTopicMails(ORG, projectId, [], loadTopic!.id, 10)
    expect(mails.map((mail) => [mail.entryId, mail.viaThread])).toEqual([
      [threads.authority.entries[1], false],
      [threads.structural.entries[1], true],
      [threads.structural.entries[0], true],
    ])
    const links = await repo.findThreadTopicLinks(ORG, threads.authority.id, threads.authority.entries)
    expect(links.thread).toHaveLength(0)
    expect(links.entries.get(threads.authority.entries[1]!)?.map((topic) => topic.name)).toEqual(['Träger DG – Lastannahme'])
  })

  it('keeps a topic and its links inside the tenant, and one name per project whatever the case', async () => {
    const [topic] = await repo.loadTopics(ORG, projectId)
    const seenByOther = await inTenant(() => db.execute(sql`SELECT id FROM project_topics WHERE id = ${topic!.id}::uuid`), OTHER_ORG)
    expect(Array.from(seenByOther)).toHaveLength(0)
    expect(await repo.findTopicMails(OTHER_ORG, projectId, [], topic!.id, 10)).toHaveLength(0)
    expect(await repo.insertTopic(ORG, projectId, USER, { name: 'träger dg – loadTopic', definition: null, tags: [] })).toBeNull()
    await expect(repo.insertTopic(OTHER_ORG, projectId, USER, { name: 'Fremd', definition: null, tags: [] })).rejects.toThrow()
  })

  it('merges a topic into another: its links move, a shared link stays one, its tags join, and it is gone', async () => {
    const [loadTopic] = await repo.loadTopics(ORG, projectId)
    const beam = await repo.insertTopic(ORG, projectId, USER, { name: 'Träger', definition: 'Der Träger im DG.', tags: ['dg', 'A-201'] })
    await repo.linkThread(target(beam!.id), threads.structural.id, USER)
    await repo.linkEntry(target(beam!.id), threads.authority.entries[0]!, USER)

    const merged = await repo.mergeTopics(ORG, projectId, beam!.id, loadTopic!.id)
    expect(merged?.tags).toEqual(['DG', 'A-201'])
    expect(await repo.findTopic(ORG, projectId, beam!.id)).toBeNull()
    const mails = await repo.findTopicMails(ORG, projectId, [], loadTopic!.id, 10)
    expect(mails.map((mail) => mail.entryId).sort()).toEqual([...threads.structural.entries, ...threads.authority.entries].sort())
    expect(await repo.mergeTopics(ORG, projectId, beam!.id, loadTopic!.id)).toBeNull()
  })

  it('splits chosen links onto a new topic, or changes nothing when one is not under the topic', async () => {
    const [loadTopic] = await repo.loadTopics(ORG, projectId)
    const refused = await repo.splitTopic(ORG, projectId, USER, loadTopic!.id, { name: 'Stellplätze', definition: null, tags: [] }, {
      threadIds: [threads.authority.id],
      entryIds: [],
    })
    expect(refused).toBe('links-missing')
    expect((await repo.loadTopics(ORG, projectId)).map((topic) => topic.name)).not.toContain('Stellplätze')

    const split = await repo.splitTopic(ORG, projectId, USER, loadTopic!.id, { name: 'Stellplätze', definition: null, tags: [] }, {
      threadIds: [],
      entryIds: [...threads.authority.entries],
    })
    expect(split).not.toBeNull()
    expect(typeof split).toBe('object')
    const moved = await repo.findTopicMails(ORG, projectId, [], (split as { id: string }).id, 10)
    expect(moved.map((mail) => mail.entryId).sort()).toEqual([...threads.authority.entries].sort())
    const left = await repo.findTopicMails(ORG, projectId, [], loadTopic!.id, 10)
    expect(left.map((mail) => mail.entryId).sort()).toEqual([...threads.structural.entries].sort())
    expect(
      await repo.splitTopic(ORG, projectId, USER, loadTopic!.id, { name: 'stellplätze', definition: null, tags: [] }, { threadIds: [threads.structural.id], entryIds: [] }),
    ).toBe('name-taken')
  })

  it('takes a thread from its topic, and the links go with their thread', async () => {
    const [, loadTopic] = await repo.loadTopics(ORG, projectId)
    expect(loadTopic?.name).toBe('Träger DG – Lastannahme')
    expect(await repo.unlinkThread(target(loadTopic!.id), threads.structural.id)).toBe(true)
    expect(await repo.unlinkThread(target(loadTopic!.id), threads.structural.id)).toBe(false)
    await repo.linkThread(target(loadTopic!.id), threads.structural.id, USER)

    await inTenant(() => db.execute(sql`DELETE FROM mail_threads WHERE id = ${threads.structural.id}::uuid`))
    expect(await repo.findTopicMails(ORG, projectId, [], loadTopic!.id, 10)).toHaveLength(0)
    expect(Array.from(await inTenant(() => db.execute(sql`SELECT id FROM mail_thread_topics WHERE thread_id = ${threads.structural.id}::uuid`)))).toHaveLength(0)
  })
})
