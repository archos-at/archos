// @vitest-environment node
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DeletionEntityType } from '@/lib/db/schema/deletion-queue'


vi.mock('@/lib/authz/project-membership', () => ({
  resolveSubjectMembership: async (_organizationId: string, userId: string) => (userId === MEMBER ? { userId } : null),
}))

const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_hold_${STAMP}`
const OTHER_ORG = `org_hold_other_${STAMP}`
const USER = `user_hold_${STAMP}`
const COLLEAGUE = `user_hold_colleague_${STAMP}`
const MEMBER = `user_hold_member_${STAMP}`
const FOLDER = '0a0a0a0a-0000-4000-8000-0000000000f1'

const PROJECT = '0a0a0a0a-0000-4000-8000-000000000001'
const OTHER_PROJECT = '0a0a0a0a-0000-4000-8000-000000000002'
const PROJECT_DOC = '0b0b0b0b-0000-4000-8000-000000000001'
const OTHER_DOC = '0b0b0b0b-0000-4000-8000-000000000002'
const SESSION_DOC = '0b0b0b0b-0000-4000-8000-000000000003'
const CHAT = `s_hold_chat_${STAMP}`

function rootCause(error: unknown): Error & { code?: string } {
  let current = error as Error
  while (current?.cause instanceof Error) current = current.cause
  return current as Error & { code?: string }
}

describe.skipIf(!url)('legal holds against live Postgres (migration 0093)', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let isCoveredByActiveHold: typeof import('./repository').isCoveredByActiveHold

  const inOrg = <T>(fn: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: USER }, fn)

  async function hold(entityType: string, entityId: string, organizationId = ORG): Promise<void> {
    await withTenant({ organizationId, userId: USER }, () =>
      db.execute(sql`
        insert into legal_holds (entity_type, entity_id, organization_id, reason, created_by)
        values (${entityType}, ${entityId}, ${organizationId}, 'integration test', ${USER})
      `),
    )
  }

  async function covered(entityType: 'document' | 'conversation' | 'project' | 'organization' | 'user', id: string) {
    return isCoveredByActiveHold(ORG, entityType, id)
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    ;({ isCoveredByActiveHold } = await import('./repository'))
    db = (await import('@/lib/db')).getDb()

    await withPlatformAccess('test seed: organizations', async () => {
      for (const org of [ORG, OTHER_ORG]) {
        await db.execute(
          sql`insert into organizations (workos_organization_id, display_name) values (${org}, ${org}) on conflict do nothing`,
        )
      }
    })
    await inOrg(async () => {
      await db.execute(sql`
        insert into projects (id, organization_id, name, created_by, collection_name) values
          (${PROJECT}, ${ORG}, 'Held', ${USER}, ${'proj_' + PROJECT}),
          (${OTHER_PROJECT}, ${ORG}, 'Free', ${USER}, ${'proj_' + OTHER_PROJECT})
      `)
      await db.execute(sql`
        insert into conversations (id, organization_id, created_by, project_id, visibility)
        values (${CHAT}, ${ORG}, ${USER}, ${PROJECT}, 'private')
      `)
      await db.execute(sql`
        insert into project_folders (id, organization_id, project_id, name, path) values (${FOLDER}, ${ORG}, ${PROJECT}, 'Akt', 'Akt')
      `)
      await db.execute(sql`
        insert into documents (id, organization_id, project_id, scope, conversation_id, filename, file_id, collection_name, created_by) values
          (${PROJECT_DOC}, ${ORG}, ${PROJECT}, 'project', null, 'plan.pdf', gen_random_uuid(), ${'proj_' + PROJECT}, ${USER}),
          (${OTHER_DOC}, ${ORG}, ${OTHER_PROJECT}, 'project', null, 'frei.pdf', gen_random_uuid(), ${'proj_' + OTHER_PROJECT}, ${COLLEAGUE}),
          (${SESSION_DOC}, ${ORG}, null, 'session', ${CHAT}, 'anhang.pdf', gen_random_uuid(), ${CHAT}, ${COLLEAGUE})
      `)
    })
  })

  beforeEach(async () => {
    await withPlatformAccess('test: clear holds', () =>
      db.execute(sql`delete from legal_holds where organization_id in (${ORG}, ${OTHER_ORG})`),
    )
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from legal_holds where organization_id in (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`delete from projects where organization_id = ${ORG}`)
      await db.execute(sql`delete from conversations where organization_id = ${ORG}`)
      await db.execute(
        sql`delete from organizations where workos_organization_id in (${ORG}, ${OTHER_ORG})`,
      )
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('covers nothing while the organization holds nothing', async () => {
    for (const [type, id] of [
      ['document', PROJECT_DOC],
      ['conversation', CHAT],
      ['project', PROJECT],
      ['organization', ORG],
    ] as const) {
      expect(await covered(type, id)).toBe(false)
    }
  })

  it('a hold on a document covers it and every container whose erasure takes it', async () => {
    await hold('document', PROJECT_DOC)

    expect(await covered('document', PROJECT_DOC)).toBe(true)
    expect(await covered('project', PROJECT)).toBe(true)
    expect(await covered('organization', ORG)).toBe(true)
    expect(await covered('document', OTHER_DOC)).toBe(false)
    expect(await covered('project', OTHER_PROJECT)).toBe(false)
    expect(await covered('conversation', CHAT)).toBe(false)
  })

  it("a hold on a chat's attachment covers the chat and the chat's project", async () => {
    await hold('document', SESSION_DOC)

    expect(await covered('conversation', CHAT)).toBe(true)
    expect(await covered('project', PROJECT)).toBe(true)
  })

  it('a hold on a container covers what is inside it', async () => {
    await hold('project', PROJECT)
    expect(await covered('document', PROJECT_DOC)).toBe(true)
    expect(await covered('conversation', CHAT)).toBe(true)
    expect(await covered('document', OTHER_DOC)).toBe(false)

    await withPlatformAccess('test: clear holds', () =>
      db.execute(sql`delete from legal_holds where organization_id = ${ORG}`),
    )
    await hold('conversation', CHAT)
    expect(await covered('document', SESSION_DOC)).toBe(true)
    expect(await covered('document', PROJECT_DOC)).toBe(false)
  })

  it('a hold on a user covers what that user created (custodian hold)', async () => {
    await hold('user', COLLEAGUE)

    expect(await covered('document', OTHER_DOC)).toBe(true)
    expect(await covered('document', SESSION_DOC)).toBe(true)
    expect(await covered('conversation', CHAT)).toBe(true)
    expect(await covered('document', PROJECT_DOC)).toBe(false)
  })

  describe('placing one', () => {
    const place = async (entityType: DeletionEntityType, entityId: string, organizationId = ORG) => {
      const { createHold } = await import('./service')
      const officer = { organizationId, userId: MEMBER, email: null } as unknown as AuthorizedSession
      return withTenant({ organizationId, userId: MEMBER }, () =>
        createHold(officer, { entityType, entityId, reason: 'dispute' }, new Request('https://app.example/api/holds')),
      )
    }

    it('takes what the organization has, also a private chat of somebody else and a person who has left', async () => {
      for (const [type, id] of [
        ['project', PROJECT],
        ['document', PROJECT_DOC],
        ['folder', FOLDER],
        ['conversation', CHAT],
        ['user', MEMBER],
        ['user', COLLEAGUE],
        ['organization', ORG],
      ] as const) {
        expect((await place(type, id)).entityId, type).toBe(id)
      }
    })

    it('holds a document whose id was typed in capitals', async () => {
      await place('document', PROJECT_DOC.toUpperCase())
      expect(await covered('document', PROJECT_DOC)).toBe(true)
    })

    it('refuses an id that names nothing of this kind in this organization', async () => {
      for (const [type, id] of [
        ['project', PROJECT_DOC],
        ['document', 'plan.pdf'],
        ['document', PROJECT],
        ['folder', PROJECT],
        ['conversation', 's_nobody'],
        ['user', 'user_nobody'],
        ['organization', OTHER_ORG],
      ] as const) {
        await expect(place(type, id), `${type} ${id}`).rejects.toMatchObject({ status: 400 })
      }
      await expect(place('project', PROJECT, OTHER_ORG)).rejects.toMatchObject({ status: 400 })
      const [left] = await inOrg(() => db.execute(sql`select count(*)::int as n from legal_holds where organization_id = ${ORG}`))
      expect(Number(left?.n)).toBe(0)
    })
  })

  it('an organization hold covers everything in it; a released one covers nothing', async () => {
    await hold('organization', ORG)
    expect(await covered('document', OTHER_DOC)).toBe(true)
    expect(await covered('conversation', CHAT)).toBe(true)

    await inOrg(() => db.execute(sql`update legal_holds set released_at = now() where organization_id = ${ORG}`))
    expect(await covered('document', OTHER_DOC)).toBe(false)
    expect(await covered('conversation', CHAT)).toBe(false)
  })

  it('covers a private chat in a project for whoever asks, a colleague who cannot read it too (0322)', async () => {
    const asColleague = <T>(fn: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: COLLEAGUE }, fn)
    expect([...(await asColleague(() => db.execute(sql`select id from conversations where id = ${CHAT}`)))]).toEqual([])

    await hold('project', PROJECT)
    expect(await asColleague(() => isCoveredByActiveHold(ORG, 'conversation', CHAT))).toBe(true)

    await withPlatformAccess('test: clear holds', () => db.execute(sql`delete from legal_holds where organization_id = ${ORG}`))
    await hold('user', USER)
    expect(await asColleague(() => isCoveredByActiveHold(ORG, 'project', PROJECT))).toBe(true)
    expect(await asColleague(() => isCoveredByActiveHold(ORG, 'conversation', CHAT))).toBe(true)
  })

  it('refuses a tenant that asks about another organization’s holds', async () => {
    await hold('organization', ORG)
    const refusal = await withTenant({ organizationId: OTHER_ORG, userId: USER }, () =>
      db.execute(sql`select legal_hold_blocks('organization', ${ORG}, ${ORG}) as held`),
    ).then(
      () => null,
      (error: unknown) => rootCause(error),
    )
    expect(refusal?.message).toMatch(/a legal hold of .* is asked from/)
  })

  it("never lets another organization's hold cover this one's rows", async () => {
    await hold('document', PROJECT_DOC, OTHER_ORG)
    await hold('organization', ORG, OTHER_ORG)

    expect(await covered('document', PROJECT_DOC)).toBe(false)
  })

  it('answers false, not an error, for an id that is not a uuid', async () => {
    await hold('user', COLLEAGUE)
    expect(await covered('document', 'not-a-uuid')).toBe(false)
    expect(await covered('project', 'not-a-uuid')).toBe(false)
  })

  it('the delete trigger refuses a covered row with GLH01 and lets it go once released', async () => {
    await hold('document', OTHER_DOC)

    const refusal = await inOrg(() => db.execute(sql`delete from documents where id = ${OTHER_DOC}`)).then(
      () => null,
      (error: unknown) => rootCause(error),
    )
    expect(refusal?.code).toBe('GLH01')
    const [still] = await inOrg(() => db.execute(sql`select count(*)::int as n from documents where id = ${OTHER_DOC}`))
    expect(Number(still.n)).toBe(1)

    await inOrg(() => db.execute(sql`update legal_holds set released_at = now() where organization_id = ${ORG}`))
    await inOrg(() => db.execute(sql`delete from documents where id = ${OTHER_DOC}`))
    const [gone] = await inOrg(() => db.execute(sql`select count(*)::int as n from documents where id = ${OTHER_DOC}`))
    expect(Number(gone.n)).toBe(0)
  })

  it("refuses a cascade that would take a held attachment with its chat's project", async () => {
    await hold('document', SESSION_DOC)

    const refusal = await withPlatformAccess('test: purge a project', () =>
      db.execute(sql`delete from projects where id = ${PROJECT}`),
    ).then(
      () => null,
      (error: unknown) => rootCause(error),
    )
    expect(refusal?.code).toBe('GLH01')

    const [left] = await inOrg(() =>
      db.execute(sql`select count(*)::int as n from conversations where id = ${CHAT}`),
    )
    expect(Number(left.n)).toBe(1)
  })
})
