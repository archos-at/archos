// @disk-inputs: ../../packages/agent/tests/fixtures/model_facing_text.json
/**
 * @vitest-environment node
 *
 * A project fact the agent proposes, accepted by a person, against a REAL Postgres through
 * the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/proposals/accepted-profile-fact.integration.spec.ts
 *
 * The patch is the worked example the agent is shown for a `project_profile_patch` card,
 * read from the agent's model-facing text, so the example cannot drift into one that
 * never applies. It is filed as the agent files it (proposal kind `project_profile`),
 * applied as the person's accept applies it, and read back from the project row:
 *   - the fact lands under its name, with its plain value, confirmed by the person who
 *     accepted it and stamped when they did;
 *   - who confirmed it and when are the acceptance's, also when the agent wrote its own;
 *   - the band the agent used to be shown (`>22m`) is refused for the fact, and nothing is filed.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ProjectProfilePatchOperation } from '@/lib/project-profile/types'

vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('@/lib/proposals/attention', () => ({
  onProposalCreated: vi.fn(async () => undefined),
  onProposalDecided: vi.fn(async () => undefined),
}))

interface CardExample {
  type: string
  title: string
  rationale: string
  patch: ProjectProfilePatchOperation[]
}

const SNAPSHOT = join(process.cwd(), '..', '..', 'packages', 'agent', 'tests', 'fixtures', 'model_facing_text.json')
const CATALOG = JSON.parse(readFileSync(SNAPSHOT, 'utf8'))['card_catalog:describe_card_catalog'].schema as {
  cards: Array<{ type: string; example: CardExample | null }>
}
const EXAMPLE = CATALOG.cards.find((card) => card.type === 'project_profile_patch')?.example

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_acceptfact_${STAMP}`
const PERSON = `user_acceptfact_${STAMP}`

describe('the accepted-fact suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })

  it('has the agent’s worked example to accept', () => {
    expect(EXAMPLE?.patch.length).toBeGreaterThan(0)
  })
})

describe.skipIf(!url)('a project fact the agent proposes, accepted by a person, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let proposals: typeof import('@/lib/proposals/service')
  let findProjectProfileInOrg: typeof import('@/lib/projects/repository').findProjectProfileInOrg
  const conversation = `conv_acceptfact_${STAMP}`
  let projectId = ''

  const person: AuthorizedSession = {
    userId: PERSON,
    email: `${PERSON}@example.test`,
    name: null,
    accessToken: '',
    organizationId: ORG,
    organizationMembershipId: `om_${PERSON}`,
    role: 'admin',
    roles: ['admin'],
    permissions: ['org:projects:administer'],
    featureFlags: null,
  }
  const asPerson = <T>(run: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: PERSON }, run)

  const fileAsTheAgentDoes = (card: CardExample) =>
    asPerson(() =>
      proposals.createProposal(person, {
        projectId,
        kind: 'project_profile',
        payload: { title: card.title, rationale: card.rationale, patch: card.patch },
        conversationId: conversation,
        answerMessageId: null,
      })
    )
  const accept = (id: string) =>
    asPerson(() => proposals.applyProposal(person, id, new Request('http://localhost/api/proposals/apply', { method: 'POST' })))
  const storedFacts = async () => (await asPerson(() => findProjectProfileInOrg(projectId, ORG)))?.profile.facts ?? {}

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    proposals = await import('@/lib/proposals/service')
    findProjectProfileInOrg = (await import('@/lib/projects/repository')).findProjectProfileInOrg
    const [row] = Array.from(
      await asPerson(() =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Hochhaus', ${PERSON}, ${`proj_acceptfact_${STAMP}`}) returning id`)
      )
    )
    projectId = String(row.id)
    await asPerson(() =>
      db.execute(sql`
        insert into conversations (id, organization_id, created_by, project_id, visibility)
        values (${conversation}, ${ORG}, ${PERSON}, ${projectId}::uuid, 'private')`)
    )
  })

  afterAll(async () => {
    if (!db) return
    await asPerson(() => db.execute(sql`delete from proposed_changes where organization_id = ${ORG}`))
    await asPerson(() => db.execute(sql`delete from conversations where organization_id = ${ORG}`))
    await asPerson(() => db.execute(sql`delete from projects where organization_id = ${ORG}`))
  })

  it('changes the project’s profile: the example’s fact, confirmed by the person who accepted it, when they did', async () => {
    const card = EXAMPLE!
    const [operation] = card.patch
    const key = operation.path.split('/')[2]
    expect(await storedFacts()).not.toHaveProperty(key)

    const filed = await fileAsTheAgentDoes(card)
    const before = new Date().toISOString()
    const decided = await accept(filed.id)
    const after = new Date().toISOString()

    expect(decided).toMatchObject({ status: 'applied', results: [{ label: card.title, ok: true }] })
    const fact = (await storedFacts())[key]
    expect(fact).toMatchObject({ value: operation.value, confidence: 'confirmed', source: 'user_confirmed' })
    expect(fact.updatedAt >= before && fact.updatedAt <= after).toBe(true)
  })

  it('takes who confirmed the fact and when from the acceptance, also when the agent wrote its own', async () => {
    const card = EXAMPLE!
    const [operation] = card.patch
    const key = operation.path.split('/')[2]
    const claimed = { value: 24, confidence: 'confirmed', source: 'onboarding', updatedAt: '2020-01-01T00:00:00.000Z' }

    const filed = await fileAsTheAgentDoes({ ...card, patch: [{ ...operation, op: 'replace', value: claimed }] })
    await accept(filed.id)

    const fact = (await storedFacts())[key]
    expect(fact).toMatchObject({ value: 24, confidence: 'confirmed', source: 'user_confirmed' })
    expect(fact.updatedAt > claimed.updatedAt).toBe(true)
  })

  it('refuses the band the agent used to be shown for the fact, and files nothing', async () => {
    const card = EXAMPLE!
    const [operation] = card.patch
    const filedBefore = await asPerson(() =>
      db.execute(sql`select id from proposed_changes where organization_id = ${ORG}`)
    )

    await expect(fileAsTheAgentDoes({ ...card, patch: [{ ...operation, value: '>22m' }] })).rejects.toMatchObject({
      status: 422,
    })
    const filedAfter = await asPerson(() =>
      db.execute(sql`select id from proposed_changes where organization_id = ${ORG}`)
    )
    expect(Array.from(filedAfter)).toHaveLength(Array.from(filedBefore).length)
  })
})
