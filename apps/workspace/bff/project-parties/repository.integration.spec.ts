/**
 * @vitest-environment node
 *
 * Project parties (migration 0369) against a REAL Postgres, through the
 * restricted runtime role: tenancy of the three tables, the one-role and
 * lowered-value CHECKs, one party per sender, and the cascade with the project.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_parties_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = 'user_pl'

describe.skipIf(!url)('project parties against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let repo: typeof import('./repository')
  let projectId: string

  const inTenant = <T>(run: () => Promise<T>, organizationId = ORG): Promise<T> => withTenant({ organizationId, userId: USER }, run)

  const added = async (name: string, role: import('./repository').NewPartyRole) => {
    const party = await repo.insertParty(ORG, projectId, USER, { name, role })
    if (party === 'name-taken') throw new Error(`${name} is taken`)
    return party
  }
  const roleLabels = async (): Promise<string[]> => (await repo.loadPartyRows(ORG, projectId)).roles.map((role) => role.label)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    const rows = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Lindenstraße 12', ${USER}, ${`proj_parties_${STAMP}`}) RETURNING id
      `),
    )
    projectId = String(Array.from(rows)[0]?.id)
  })

  afterAll(async () => {
    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
    await inTenant(() => db.execute(sql`DELETE FROM party_roles WHERE organization_id = ${ORG}`))
  })

  it('keeps a party and its rules inside the tenant', async () => {
    const party = await added('IB Keller', { roleKey: 'structural', roleId: null })
    await repo.insertPartyAddress(ORG, projectId, USER, { partyId: party.id, kind: 'address', value: 't.keller@ib-keller.example' })

    const rows = await repo.loadPartyRows(ORG, projectId)
    expect(rows.parties.map((row) => row.name)).toEqual(['IB Keller'])
    expect(rows.rules.map((rule) => rule.value)).toEqual(['t.keller@ib-keller.example'])

    const seenByOther = await inTenant(() => db.execute(sql`SELECT id FROM project_parties WHERE id = ${party.id}::uuid`), OTHER_ORG)
    expect(Array.from(seenByOther)).toHaveLength(0)
    expect((await repo.loadPartyRows(OTHER_ORG, projectId)).rules).toHaveLength(0)
    await expect(repo.insertParty(OTHER_ORG, projectId, USER, { name: 'Fremd', role: { roleKey: 'client', roleId: null } })).rejects.toThrow()
  })

  it('gives one sender to one party, and one name to one party, whatever the case', async () => {
    const other = await added('Prüfamt', { roleKey: 'checking_engineer', roleId: null })
    const again = await repo.insertPartyAddress(ORG, projectId, USER, { partyId: other.id, kind: 'address', value: 't.keller@ib-keller.example' })
    expect(again).toBeNull()
    expect(await repo.insertParty(ORG, projectId, USER, { name: 'ib keller', role: { roleKey: 'structural', roleId: null } })).toBe('name-taken')
    expect(await repo.updateParty(ORG, projectId, USER, other.id, { name: 'IB KELLER' })).toBe('name-taken')
  })

  it('writes a new party with its rule or not at all', async () => {
    const taken = await repo.insertPartyWithAddress(ORG, projectId, USER, { name: 'Neu GmbH', role: { roleKey: 'contractor', roleId: null } }, { kind: 'address', value: 't.keller@ib-keller.example' })
    expect(taken).toBe('address-taken')
    expect((await repo.loadPartyRows(ORG, projectId)).parties.map((row) => row.name)).not.toContain('Neu GmbH')
    expect(await repo.insertPartyWithAddress(ORG, projectId, USER, { name: 'ib keller', role: { roleKey: 'structural', roleId: null } }, { kind: 'address', value: 'x@neu.example' })).toBe('name-taken')
  })

  it('adds a role named on the spot with its party, and leaves none behind when the party is refused', async () => {
    const refused = await repo.insertPartyWithAddress(ORG, projectId, USER, { name: 'IB KELLER', role: { roleLabel: 'Akustik' } }, { kind: 'address', value: 'a@akustik.example' })
    expect(refused).toBe('name-taken')
    expect((await repo.loadPartyRows(ORG, projectId)).roles.map((role) => role.label)).not.toContain('Akustik')
    const written = await repo.insertPartyWithAddress(ORG, projectId, USER, { name: 'Akustik Berger', role: { roleLabel: 'Akustik' } }, { kind: 'address', value: 'a@akustik.example' })
    expect(written).toMatchObject({ party: { name: 'Akustik Berger', roleKey: null } })
    const rows = await repo.loadPartyRows(ORG, projectId)
    expect(rows.roles.find((role) => role.label === 'Akustik')?.id).toBe((written as { party: { roleId: string } }).party.roleId)
  })

  it('keeps no role named with a party or a change that is refused', async () => {
    const berger = (await repo.loadPartyRows(ORG, projectId)).parties.find((party) => party.name === 'Akustik Berger')!
    expect(await repo.insertParty(ORG, projectId, USER, { name: 'ib keller', role: { roleLabel: 'Vermessung' } })).toBe('name-taken')
    expect(await repo.updateParty(ORG, projectId, USER, berger.id, { name: 'IB Keller', role: { roleLabel: 'Vermessung' } })).toBe('name-taken')
    expect(await repo.updateParty(ORG, projectId, USER, projectId, { role: { roleLabel: 'Vermessung' } })).toBe('missing')
    expect(await roleLabels()).not.toContain('Vermessung')
    expect(await repo.updateParty(ORG, projectId, USER, berger.id, { role: { roleLabel: 'akustik' } })).toMatchObject({ name: 'Akustik Berger', roleId: berger.roleId })
  })

  it('refuses a party with two roles or none, and a rule not lowered', async () => {
    const licht = await added('Licht & Raum', { roleLabel: 'Lichtplanung' })
    await expect(repo.insertParty(ORG, projectId, USER, { name: 'Zwei', role: { roleKey: 'client', roleId: licht.roleId } as never })).rejects.toThrow()
    await expect(repo.insertParty(ORG, projectId, USER, { name: 'Keine', role: { roleKey: null, roleId: null } as never })).rejects.toThrow()
    await expect(
      repo.insertPartyAddress(ORG, projectId, USER, { partyId: licht.id, kind: 'domain', value: 'Licht-Raum.example' }),
    ).rejects.toThrow()
  })

  it('lists the office roles this project uses first, beside parties with a default role', async () => {
    await inTenant(() => db.execute(sql`INSERT INTO party_roles (organization_id, label, created_by) VALUES (${ORG}, 'Aufzug', ${USER})`))
    await added('ZS Planung', { roleLabel: 'Zivilschutz' })
    const labels = await roleLabels()
    expect(labels.slice(0, 3).sort()).toEqual(['Akustik', 'Lichtplanung', 'Zivilschutz'])
    expect(labels.indexOf('Aufzug')).toBeGreaterThan(labels.indexOf('Zivilschutz'))
  })

  it('removes a rule, and the rules go with their party and the parties with the project', async () => {
    const rows = await repo.loadPartyRows(ORG, projectId)
    const rule = rows.rules[0]
    expect((await repo.deletePartyAddress(ORG, projectId, rule.id))?.id).toBe(rule.id)
    const keller = rows.parties.find((party) => party.name === 'IB Keller')!
    await repo.insertPartyAddress(ORG, projectId, USER, { partyId: keller.id, kind: 'domain', value: 'ib-keller.example' })
    expect(await repo.deleteParty(ORG, projectId, keller.id)).toBe(true)
    expect((await repo.loadPartyRows(ORG, projectId)).rules.filter((candidate) => candidate.partyId === keller.id)).toHaveLength(0)

    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE id = ${projectId}::uuid`))
    const left = await repo.loadPartyRows(ORG, projectId)
    expect(left.parties).toHaveLength(0)
    expect(left.roles.map((role) => role.label).sort()).toEqual(['Akustik', 'Aufzug', 'Lichtplanung', 'Zivilschutz'])
  })
})
