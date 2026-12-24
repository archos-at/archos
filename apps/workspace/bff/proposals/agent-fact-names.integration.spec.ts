// @disk-inputs: ../../packages/agent/src/agent/profile_fact_names.json, ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 *
 * Facts the agent proposes under the names it is given, accepted by a person, against a REAL
 * Postgres through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/proposals/agent-fact-names.integration.spec.ts
 *
 * The names are read from the list the agent's package holds (profile_fact_names.json, written
 * from the intake definition), never typed here. The card is filed as the agent files it
 * (proposal kind `project_profile`), applied as the person's accept applies it, and the stored
 * profile is then read the way the workspace reads it:
 *   - the brief shows each fact under its intake question, not under "Additional context";
 *   - the intake reads each as the answer to its question;
 *   - the building class is derived from them, as facts and not as suggestions.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ProfileFactNames } from '@/lib/project-intake/fact-names'
import type { ProjectPrimitiveValue, ProjectProfilePatchOperation } from '@/lib/project-profile/types'

vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('@/lib/proposals/attention', () => ({
  onProposalCreated: vi.fn(async () => undefined),
  onProposalDecided: vi.fn(async () => undefined),
}))

const AGENT_LIST = join(process.cwd(), '..', '..', 'packages', 'agent', 'src', 'agent', 'profile_fact_names.json')
const NAMES = JSON.parse(readFileSync(AGENT_LIST, 'utf8')) as ProfileFactNames

const BUILDING_CLASS = NAMES.facts.find((fact) => fact.derivedFrom)
const FEEDS = NAMES.facts.filter((fact) => BUILDING_CLASS?.derivedFrom?.includes(fact.name))
const PLACE = NAMES.facts.filter((fact) => fact.name === 'country' || fact.name === 'federal_state')

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_factnames_${STAMP}`
const PERSON = `user_factnames_${STAMP}`

describe('the agent-fact-names suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })

  it('has the facts the agent is given that the building class is derived from', () => {
    expect(FEEDS.length).toBeGreaterThan(0)
    expect(PLACE).toHaveLength(2)
  })
})

describe.skipIf(!url)('facts the agent proposes under its names, accepted by a person, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let proposals: typeof import('@/lib/proposals/service')
  let findProjectProfileInOrg: typeof import('@/lib/projects/repository').findProjectProfileInOrg
  const conversation = `conv_factnames_${STAMP}`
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
          values (${ORG}, 'Mehrparteienhaus', ${PERSON}, ${`proj_factnames_${STAMP}`}) returning id`)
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

  it('lands each fact where the brief, the intake and the building class read it', async () => {
    const { multiFamilyHouse } = await import('@/lib/project-intake/building-class.fixtures')
    const { deriveAll } = await import('@/lib/project-intake/derivation-view')
    const { THREE_COUNTRIES } = await import('@/lib/project-intake/setup-countries.fixtures')
    const { projectIntakeDefinitionV1 } = await import('@/lib/project-profile/intake-definition')
    const { answersFromProfile } = await import('@/lib/project-profile/intake-profile')
    const { buildProjectBriefView } = await import('@/lib/project-profile/brief-view')

    const values: Record<string, ProjectPrimitiveValue> = { country: 'at', federal_state: 'vienna', ...multiFamilyHouse }
    const proposed = [...PLACE, ...FEEDS].filter((fact) => values[fact.name] !== undefined)
    const patch: ProjectProfilePatchOperation[] = proposed.map((fact) => ({
      op: 'add',
      path: `/facts/${fact.key}`,
      value: values[fact.name],
    }))
    const card = { title: 'Projektkontext aktualisieren: Bauwerk 1', rationale: 'Aus dem Gespräch.', patch }

    const filed = await asPerson(() =>
      proposals.createProposal(person, {
        projectId,
        kind: 'project_profile',
        payload: card,
        conversationId: conversation,
        answerMessageId: null,
      })
    )
    const decided = await asPerson(() =>
      proposals.applyProposal(person, filed.id, new Request('http://localhost/api/proposals/apply', { method: 'POST' }))
    )
    expect(decided).toMatchObject({ status: 'applied', results: [{ label: card.title, ok: true }] })

    const profile = (await asPerson(() => findProjectProfileInOrg(projectId, ORG)))!.profile
    for (const fact of proposed) {
      expect(profile.facts[fact.key], fact.key).toMatchObject({ value: values[fact.name], source: 'user_confirmed' })
    }

    const brief = buildProjectBriefView(profile)
    const shown = brief.groups.filter((group) => group.id !== 'other').flatMap((group) => group.facts.map((fact) => fact.key))
    expect(shown).toEqual(expect.arrayContaining(proposed.map((fact) => fact.key)))
    expect(brief.groups.find((group) => group.id === 'other')).toBeUndefined()

    const { answers } = answersFromProfile(profile, projectIntakeDefinitionV1)
    const questionOf = (name: string) =>
      projectIntakeDefinitionV1.stages.flatMap((stage) => stage.questions).find((question) => question.writesTo === `/facts/${name}/value`)!
    for (const fact of proposed) {
      const question = questionOf(fact.name)
      const answer = fact.scope === 'building' ? answers[`${question.id}@${fact.key.split('@')[1]}`] : answers[question.id]
      expect(answer, fact.key).toBeDefined()
    }

    const [derived] = deriveAll(profile, projectIntakeDefinitionV1, { records: THREE_COUNTRIES })
    expect(derived.value).toEqual(expect.any(Number))
    expect(derived.missing).toEqual([])
    expect(derived.inputs.map(({ key, suggested }) => ({ key, suggested }))).toEqual(
      expect.arrayContaining(proposed.filter((fact) => FEEDS.includes(fact)).map((fact) => ({ key: fact.key, suggested: false })))
    )
  })
})
