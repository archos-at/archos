/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_moves_up_${STAMP}`
const ME = `user_moves_up_${STAMP}`
const OLDER = `s_moves_up_older_${STAMP}`
const NEWER = `s_moves_up_newer_${STAMP}`

describe.skipIf(!url)('a chat moves to the top of the history when a message is written in it (#2557)', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let repository: typeof import('@/lib/conversations/repository')

  const asMe = <T>(fn: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: ME }, fn)
  const history = () =>
    asMe(() => repository.listVisibleConversations(ORG, ME, { place: 'personal' })).then((rows) => rows.map((row) => row.id))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    db = (await import('@/lib/db')).getDb()
    ;({ withTenant } = await import('@/lib/db/tenant-context'))
    repository = await import('@/lib/conversations/repository')
    await asMe(() =>
      db.execute(sql`
        insert into conversations (id, organization_id, created_by, title, project_id, started_in_personal, updated_at)
        values (${OLDER}, ${ORG}, ${ME}, 'Stiegenhaus', null, true, now() - interval '2 days'),
               (${NEWER}, ${ORG}, ${ME}, 'Fassade', null, true, now() - interval '1 day')`)
    )
  })

  it('lists the chat written in last first, not the one renamed last', async () => {
    expect(await history()).toEqual([NEWER, OLDER])

    await asMe(() => repository.insertMessages([{ conversationId: OLDER, role: 'user', content: 'Wie breit muss die Stiege sein?' }]))

    expect(await history()).toEqual([OLDER, NEWER])
  })
})
