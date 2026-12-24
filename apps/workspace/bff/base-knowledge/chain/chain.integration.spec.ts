// @disk-inputs: ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json
/**
 * @vitest-environment node
 *
 * The Austria pack in the records, against a REAL Postgres (migration 0211,
 * ADR-0168), every office read through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/base-knowledge/chain/chain.integration.spec.ts
 *
 * The EU and Austria packs enter as change requests, reviewed, approved and
 * published like any platform change (there is no seed path), and then:
 * - an Austrian office reads the chain for Steiermark: OIB-RL 2 binds in 2019
 *   and 2023 only guides (defect 7), with the route;
 * - the EU pack follows an entitled member: an Austrian office reads the CPR,
 *   a German office with no Austrian entitlement reads nothing of either;
 * - a record of another pack is read only where a released relation reaches
 *   it, and stops being read when that relation is rolled back;
 * - a relation is append-only and names records of its own owner or the platform's.
 *
 * Publishes Austria's real territory ids, which `platform.integration.spec.ts`
 * publishes too: it runs one file at a time (`scripts/rls-test-db.sh`).
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { publishedRequest } from '../platform/testing/lifecycle'

vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: async () => true }))
vi.mock('@/lib/knowledge/service', () => ({
  reingestKnowledgeBaseDocuments: async (names: string[]) => ({ status: 'pending', queued: names, unknown: [], message: '' }),
  getKnowledgeBaseStatus: async () => ({ files: [] }),
}))

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const AUSTRIAN = `org_chain_${RUN}_at`
const GERMAN = `org_chain_${RUN}_de`
const SECOND_AUSTRIAN = `org_chain_${RUN}_at2`
const BRITISH = `org_chain_${RUN}_gb`
const AUTHOR = 'user_chain_author'
const EXPERT = 'user_chain_expert'
const ACTOR = { by: EXPERT, decisionSource: 'app' as const }

const pack = (name: string): { countryId: string; title: string; records: unknown[] } =>
  JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'configs', 'knowledge-packs', name), 'utf8'))

describe.skipIf(!url)('the Austria pack against Postgres', () => {
  let store: typeof import('../platform/store')
  let release: typeof import('../platform/release')
  let wire: typeof import('../platform/wire')
  let load: typeof import('./load')
  let resolve: typeof import('./resolve')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  async function published(countryId: string, title: string, raw: unknown[]): Promise<string> {
    const records = Array.from({ length: Math.ceil(raw.length / wire.MAX_PROPOSED_RECORDS) }, (_, i) =>
      wire.proposeRecordsBodySchema.parse({ records: raw.slice(i * wire.MAX_PROPOSED_RECORDS, (i + 1) * wire.MAX_PROPOSED_RECORDS) }).records,
    ).flat()
    return publishedRequest({ title, countryId, records }, { author: AUTHOR, expert: EXPERT })
  }


  const bindingOf = async (organizationId: string, leaf: string, workId: string) => {
    const { graph, truncated } = await load.loadGraph(organizationId, leaf)
    expect(truncated).toBe(false)
    return resolve
      .resolveChain(graph, leaf, '2026-11-10')
      .uses.filter((use) => use.workId === workId)
      .map((use) => [use.editionId, use.role])
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    store = await import('../platform/store')
    release = await import('../platform/release')
    wire = await import('../platform/wire')
    load = await import('./load')
    resolve = await import('./resolve')
    for (const [organizationId, home] of [
      [AUSTRIAN, 'AT'],
      [GERMAN, 'DE'],
      [SECOND_AUSTRIAN, 'AT'],
      [BRITISH, 'GB'],
    ] as const) {
      await withTenant({ organizationId }, () =>
        db.execute(sql`INSERT INTO organizations (workos_organization_id, home_country) VALUES (${organizationId}, ${home})`),
      )
    }
    const eu = pack('eu.json')
    const at = pack('at.json')
    await published(eu.countryId, eu.title, eu.records)
    await published(at.countryId, at.title, at.records)
  })

  afterAll(async () => {
    await withPlatformAccess('chain spec cleanup', async () => {
      await db.execute(sql`DELETE FROM organizations WHERE workos_organization_id IN (${AUSTRIAN}, ${GERMAN}, ${SECOND_AUSTRIAN}, ${BRITISH})`)
    })
  })

  it('reads the chain for Steiermark: OIB-RL 2 binds in 2019, and 2023 only guides (defect 7)', async () => {
    expect(await bindingOf(AUSTRIAN, 'AT-6', 'work:oib-rl-2')).toEqual([
      ['edition:oib-rl-2-2019', 'binding'],
      ['edition:oib-rl-2-2023', 'guidance'],
    ])
    expect(await bindingOf(AUSTRIAN, 'AT-9', 'work:oib-rl-2')).toEqual([
      ['edition:oib-rl-2-2023', 'binding'],
      ['edition:oib-rl-2-2019', 'information'],
    ])
    const { graph } = await load.loadGraph(AUSTRIAN, 'AT-6')
    expect(graph.editions.get('edition:oib-rl-2-2023')?.corpusFiles).toEqual(['oib-rl_2_ausgabe_mai_2023.pdf'])
  })

  it('reads where each OIB edition binds across the country, by Land name, and nothing for an office without it', async () => {
    const { editionsOn } = await import('../context/resolve')
    const editions = editionsOn(await load.loadEditionBindings(AUSTRIAN, ['AT']), '2026-11-10')
    const rl6 = Object.fromEntries(editions.filter((edition) => edition.editionId.startsWith('edition:oib-rl-6-')).map((edition) => [edition.editionId, edition.bindings.map((binding) => binding.territory)]))
    expect(rl6['edition:oib-rl-6-2025']).toEqual(['Burgenland', 'Tirol', 'Wien'])
    expect(rl6['edition:oib-rl-6-2015']).toEqual(['Salzburg'])
    expect(editions.find((edition) => edition.editionId === 'edition:oib-rl-2-2019')).toMatchObject({
      designation: 'OIB-Richtlinie 2',
      title: 'Brandschutz',
      bindings: expect.arrayContaining([expect.objectContaining({ territory: 'Steiermark', address: 'StBTV 2020', since: '2020-09-01', sourceUrl: expect.stringMatching(/^https:/) })]),
    })
    expect(editions.find((edition) => edition.editionId === 'edition:oib-rl-2-2023')?.corpusFiles).toEqual(['oib-rl_2_ausgabe_mai_2023.pdf'])
    expect(await load.loadEditionBindings(GERMAN, ['AT'])).toEqual({ editions: [], bindings: [], territoryNames: new Map() })
  })

  it('knows where the file of an edition is published, both ways, and tells it only an office that may read it', async () => {
    const { editionAddresses } = await import('../context/edition-addresses')
    const file = 'oib-rl_2_ausgabe_mai_2023.pdf'
    const [byFile] = await editionAddresses(AUSTRIAN, { files: [file, 'nowhere.pdf'], urls: [] })
    expect(byFile).toEqual({ corpusFile: file, url: expect.stringMatching(/^https:/) })
    expect(await editionAddresses(AUSTRIAN, { files: [], urls: [byFile!.url] })).toContainEqual(byFile)
    expect(await editionAddresses(GERMAN, { files: [file], urls: [byFile!.url] })).toEqual([])
  })

  it('reads the paragraphs that deviate from an edition, and which edition each commentary edition explains', async () => {
    const cite = [{ url: 'https://www.oib.or.at/', note: 'fixture' }]
    await published('AT', `Erläuterungen ${RUN}`, [
      { type: 'work', key: `notes-${RUN}`, kind: 'commentary', title: 'Erläuterungen', territoryIds: ['AT'], citations: cite },
      { type: 'edition', key: `notes-${RUN}-2019`, workKey: `notes-${RUN}`, label: 'Ausgabe April 2019', issuedOn: '2019-04-12', citations: cite },
      { type: 'edition', key: `notes-${RUN}-2023`, workKey: `notes-${RUN}`, label: 'Ausgabe Mai 2023', issuedOn: '2023-05-25', citations: cite },
      { type: 'relation', key: `notes-${RUN}-interprets`, relationType: 'interprets', from: { type: 'work', key: `notes-${RUN}` }, to: { type: 'work', key: 'oib-rl-2' }, citations: cite },
    ])
    const { editionsOn } = await import('../context/resolve')
    const editions = editionsOn(await load.loadEditionBindings(AUSTRIAN, ['AT']), '2026-12-19')
    const edition = (id: string) => editions.find((item) => item.editionId === id)
    expect(edition('edition:oib-rl-2-2019')?.bindings.find((binding) => binding.territory === 'Vorarlberg')).toMatchObject({
      address: '§ 11 Abs. 1 Vbg. BTV idF LGBl. 67/2021',
      deviations: ['§ 11 Abs. 2 bis 8 Vbg. BTV idF LGBl. 67/2021'],
    })
    expect(edition(`edition:notes-${RUN}-2019`)).toMatchObject({ bindings: [], interprets: 'edition:oib-rl-2-2019' })
    expect(edition(`edition:notes-${RUN}-2023`)).toMatchObject({ bindings: [], interprets: 'edition:oib-rl-2-2023' })
  })

  it('walks from the chain to every use the whole pack graph gives, in every Land', async () => {
    const { graphFromProposals } = await import('./from-proposals')
    const { resolveKnowledgeContext } = await import('../context/resolve')
    const whole = graphFromProposals([...pack('eu.json').records, ...pack('at.json').records].map((record) => wire.proposedRecordSchema.parse(record)))
    const contextOf = (graph: typeof whole, land: string) =>
      resolveKnowledgeContext({
        homeCountry: 'AT',
        entitled: new Set(['AT']),
        released: new Set(['AT']),
        sites: [{ territoryId: land, certainty: 'verified', basis: 'project' }],
        graph,
        truncated: false,
        date: '2026-11-10',
        now: new Date('2026-11-10T12:00:00Z'),
        procedures: [],
        packSeqs: {},
      })
    for (const land of ['AT-1', 'AT-2', 'AT-3', 'AT-4', 'AT-5', 'AT-6', 'AT-7', 'AT-8', 'AT-9']) {
      const walked = await load.loadGraph(AUSTRIAN, land)
      expect(walked.truncated, land).toBe(false)
      const context = contextOf(walked.graph, land)
      const expected = contextOf(whole, land)
      expect(expected.uses.length, land).toBeGreaterThan(0)
      expect(context.gate, land).toEqual(expected.gate)
      expect(context.uses, land).toEqual(expect.arrayContaining(expected.uses))
    }
  })

  it('reads nothing of another Land’s chain: a relation that touches only XS-2 stays out of XS-1’s graph', async () => {
    const SYNTHETIC = `org_chain_${RUN}_xs`
    await withTenant({ organizationId: SYNTHETIC }, () =>
      db.execute(sql`INSERT INTO organizations (workos_organization_id, home_country) VALUES (${SYNTHETIC}, 'XS')`),
    )
    const binds = (key: string, from: string, to: string) => ({ type: 'relation', key, relationType: 'makes_binding', mode: 'dynamic_reference', from: { type: 'work', key: from }, to: { type: 'work', key: to } })
    await published('XS', `Synthetic country ${RUN}`, [
      { type: 'territory', id: 'XS', kind: 'country', name: 'Synthetic', coverageLevel: 'core' },
      { type: 'territory', id: 'XS-1', kind: 'state', name: 'XS-1', parents: [{ id: 'XS' }] },
      { type: 'territory', id: 'XS-2', kind: 'state', name: 'XS-2', parents: [{ id: 'XS' }] },
      { type: 'work', key: `code-xs-1-${RUN}`, kind: 'statute', title: 'Code XS-1', territoryIds: ['XS-1'] },
      { type: 'work', key: `code-xs-2-${RUN}`, kind: 'statute', title: 'Code XS-2', territoryIds: ['XS-2'] },
      { type: 'work', key: `shared-${RUN}`, kind: 'technical_standard', title: 'Shared standard' },
      { type: 'edition', key: `shared-${RUN}-2021`, workKey: `shared-${RUN}`, label: '2021', issuedOn: '2021-01-01' },
      { type: 'work', key: `own-${RUN}`, kind: 'technical_standard', title: 'XS-2 only' },
      { type: 'edition', key: `own-${RUN}-2021`, workKey: `own-${RUN}`, label: '2021', issuedOn: '2021-01-01' },
      binds(`xs-1-shared-${RUN}`, `code-xs-1-${RUN}`, `shared-${RUN}`),
      binds(`xs-2-shared-${RUN}`, `code-xs-2-${RUN}`, `shared-${RUN}`),
      binds(`xs-2-own-${RUN}`, `code-xs-2-${RUN}`, `own-${RUN}`),
    ])
    try {
      const { graph, truncated } = await load.loadGraph(SYNTHETIC, 'XS-1')
      expect(truncated).toBe(false)
      expect(graph.relations.map((relation) => relation.id)).toEqual([`relation:xs-1-shared-${RUN}`])
      expect([...graph.works.keys()].sort()).toEqual([`work:code-xs-1-${RUN}`, `work:shared-${RUN}`])
      expect((await load.loadGraph(SYNTHETIC, 'XS-2')).graph.relations.map((relation) => relation.id).sort()).toEqual([`relation:xs-2-own-${RUN}`, `relation:xs-2-shared-${RUN}`])
    } finally {
      await withPlatformAccess('chain spec cleanup', () => db.execute(sql`DELETE FROM organizations WHERE workos_organization_id = ${SYNTHETIC}`))
    }
  })

  it('reads a work’s identifiers at its source as its sourceRefs, by scheme, and nothing else of them', async () => {
    await published('AT', 'A Viennese statute read live at RIS', [
      {
        type: 'work',
        key: `wien-statute-${RUN}`,
        kind: 'statute',
        title: 'Testgesetz für Wien',
        designation: 'TG Wien',
        territoryIds: ['AT-9'],
        identifiers: { 'ris_gesetzesnummer': '20000006', eli: `https://example.test/eli/lgbl/w/${RUN}/` },
        citations: [{ url: 'https://www.ris.bka.gv.at/', note: 'fixture' }],
      },
    ])
    const { graph } = await load.loadGraph(AUSTRIAN, 'AT-9')
    expect(graph.works.get(`work:wien-statute-${RUN}`)?.sourceRefs).toEqual([
      { scheme: 'eli', value: `https://example.test/eli/lgbl/w/${RUN}/` },
      { scheme: 'ris_gesetzesnummer', value: '20000006' },
    ])
  })

  it('reads an edition’s scope, its scope words and the page its text opens at (0221, 0348, ADR-0178)', async () => {
    const scope = {
      inputs: [{ key: 'uses', type: 'codes' }],
      output: { type: 'boolean' },
      rows: [{ id: 'production', when: { in: ['production', { var: 'uses' }] }, then: true }],
      otherwise: { then: false },
    }
    await published('AT', 'A scoped guideline', [
      { type: 'work', key: `scoped-${RUN}`, kind: 'guideline', title: 'Scoped guideline', territoryIds: ['AT'], citations: [{ url: 'https://www.oib.or.at/', note: 'fixture' }] },
      {
        type: 'edition',
        key: `scoped-${RUN}-2023`,
        workKey: `scoped-${RUN}`,
        label: '2023',
        issuedOn: '2023-05-25',
        appliesWhen: scope,
        scopeTerms: ['Fabrik'],
        citations: [{ url: 'https://www.oib.or.at/', quote: 'Brandschutz in einer Fabrik', note: 'fixture' }],
      },
      {
        type: 'manifestation',
        key: `scoped-${RUN}-text`,
        editionKey: `scoped-${RUN}-2023`,
        form: 'text',
        licenceClass: 'public_open',
        citations: [{ url: `https://example.test/scoped/${RUN}.pdf`, note: 'fixture' }],
      },
    ])
    const { graph } = await load.loadGraph(AUSTRIAN, 'AT-9')
    const edition = graph.editions.get(`edition:scoped-${RUN}-2023`)
    expect(edition?.appliesWhen?.output).toEqual({ type: 'boolean' })
    expect(edition?.scopeTerms).toEqual(['Fabrik'])
    expect(edition?.sourceUrl).toBe(`https://example.test/scoped/${RUN}.pdf`)
  })

  it('reads which text an edition holds: the language and the status of its manifestation', async () => {
    await published('AT', 'A guideline held in French', [
      { type: 'work', key: `lang-${RUN}`, kind: 'guideline', title: 'A guideline', territoryIds: ['AT'], citations: [{ url: 'https://example.test/', note: 'fixture' }] },
      { type: 'edition', key: `lang-${RUN}-2023`, workKey: `lang-${RUN}`, label: '2023', issuedOn: '2023-05-25', citations: [{ url: 'https://example.test/', note: 'fixture' }] },
      { type: 'edition', key: `lang-${RUN}-2019`, workKey: `lang-${RUN}`, label: '2019', issuedOn: '2019-04-12', citations: [{ url: 'https://example.test/', note: 'fixture' }] },
      { type: 'manifestation', key: `lang-${RUN}-text`, editionKey: `lang-${RUN}-2023`, form: 'text', language: 'fr-CH', licenceClass: 'public_open', citations: [{ url: 'https://example.test/', note: 'fixture' }] },
    ])
    const { graph } = await load.loadGraph(AUSTRIAN, 'AT-9')
    expect(graph.editions.get(`edition:lang-${RUN}-2023`)?.text).toEqual({ language: 'fr-CH', status: 'authentic' })
    expect(graph.editions.get(`edition:lang-${RUN}-2019`)?.text).toBeNull()
  })

  it('reads the EU pack through an entitled member, and a German office reads neither', async () => {
    expect(await bindingOf(AUSTRIAN, 'AT-9', 'work:eu-cpr')).toEqual([['edition:eu-cpr-305-2011', 'binding']])
    const { graph } = await load.loadGraph(GERMAN, 'AT-9')
    expect([...graph.works.keys()]).toEqual([])
    expect(graph.relations).toEqual([])
    const raw = await withTenant({ organizationId: GERMAN }, () =>
      db.execute(sql`SELECT id FROM knowledge_records WHERE organization_id IS NULL AND (country_id = 'EU' OR country_id = 'AT')`),
    )
    expect(raw).toHaveLength(0)
  })

  it('walks to the EU on the time path too, from a Land and from a code with no record', async () => {
    const { readTerritoryChain } = await import('../time/repository')
    for (const land of ['AT-9', 'AT-0']) {
      expect(await readTerritoryChain(AUSTRIAN, land, '2026-11-10'), land).toEqual(expect.arrayContaining([land, 'AT', 'EU']))
      expect(await readTerritoryChain(AUSTRIAN, land, '1994-12-31'), land).not.toContain('EU')
    }
  })

  it('reads no EU record through a membership that has ended', async () => {
    const euRecords = async (organizationId: string) =>
      withTenant({ organizationId }, () => db.execute(sql`SELECT id FROM knowledge_records WHERE organization_id IS NULL AND country_id = 'EU'`))
    expect((await euRecords(AUSTRIAN)).length).toBeGreaterThan(0)
    await published('GB', `United Kingdom ${RUN}`, [
      {
        type: 'territory',
        id: 'GB',
        kind: 'country',
        name: 'United Kingdom',
        parents: [{ id: 'EU', validFrom: '1973-01-01', validTo: '2020-02-01' }],
      },
    ])
    expect(await euRecords(BRITISH)).toHaveLength(0)
  })

  it('reads a record of another pack only where a released relation reaches it, and not after its rollback', async () => {
    await published('CH', `SIA listing ${RUN}`, [
      { type: 'work', key: `sia-500-${RUN}`, kind: 'technical_standard', title: 'Hindernisfreie Bauten', designation: 'SIA 500' },
      { type: 'edition', key: `sia-500-2009-${RUN}`, workKey: `sia-500-${RUN}`, label: '2009', issuedOn: '2009-01-01' },
    ])
    const visible = async () =>
      (
        await withTenant({ organizationId: AUSTRIAN }, () =>
          db.execute<{ id: string }>(sql`SELECT id FROM knowledge_records WHERE id IN (${`work:sia-500-${RUN}`}, ${`edition:sia-500-2009-${RUN}`})`),
        )
      ).map((row) => row.id)
    expect(await visible()).toEqual([])
    const relation = await published('AT', `Wien references SIA 500 ${RUN}`, [
      {
        type: 'relation',
        key: `wien-sia-${RUN}`,
        relationType: 'makes_binding',
        mode: 'static_reference',
        from: { type: 'work', key: 'wbtv' },
        to: { type: 'edition', key: `sia-500-2009-${RUN}` },
      },
    ])
    expect((await visible()).sort()).toEqual([`edition:sia-500-2009-${RUN}`, `work:sia-500-${RUN}`])
    expect(await bindingOf(AUSTRIAN, 'AT-9', `work:sia-500-${RUN}`)).toEqual([[`edition:sia-500-2009-${RUN}`, 'binding']])
    const { readWorkInTime } = await import('../time/repository')
    expect((await readWorkInTime(AUSTRIAN, `work:sia-500-${RUN}`))?.work.editions.map((edition) => edition.id)).toEqual([`edition:sia-500-2009-${RUN}`])
    expect(await readWorkInTime(GERMAN, `work:sia-500-${RUN}`)).toBeNull()
    const german = await withTenant({ organizationId: GERMAN }, () =>
      db.execute(sql`SELECT id FROM knowledge_records WHERE id = ${`work:sia-500-${RUN}`}`),
    )
    expect(german).toHaveLength(0)
    await release.rollbackChangeRequest(relation, 'spec: the reference goes', ACTOR)
    expect(await visible()).toEqual([])
    expect(await readWorkInTime(AUSTRIAN, `work:sia-500-${RUN}`)).toBeNull()
  })

  it('reads an office relation for its own office only, as a route the office maintains', async () => {
    const relationId = `relation:office-${RUN}`
    const revisionId = crypto.randomUUID()
    await withTenant({ organizationId: AUSTRIAN }, async () => {
      await db.execute(sql`INSERT INTO knowledge_records (id, organization_id, type, created_by) VALUES (${relationId}, ${AUSTRIAN}, 'relation', ${AUTHOR})`)
      await db.execute(sql`INSERT INTO knowledge_revisions (revision_id, record_id, record_type, organization_id, created_by)
        VALUES (${revisionId}, ${relationId}, 'relation', ${AUSTRIAN}, ${AUTHOR})`)
      await db.execute(sql`INSERT INTO knowledge_relation_revisions
        (revision_id, record_id, organization_id, relation_type, mode, from_id, from_type, to_id, to_type)
        VALUES (${revisionId}, ${relationId}, ${AUSTRIAN}, 'makes_binding', 'declared', 'work:wbtv', 'work', 'edition:oib-rl-6-2019', 'edition')`)
      await db.execute(sql`UPDATE knowledge_records SET head_revision_id = ${revisionId} WHERE id = ${relationId}`)
    })
    const own = await load.loadGraph(AUSTRIAN, 'AT-9')
    expect(own.graph.relations.find((relation) => relation.id === relationId)?.owner).toBe('office')
    const rl6 = resolve
      .resolveChain(own.graph, 'AT-9', '2026-11-10')
      .uses.find((use) => use.editionId === 'edition:oib-rl-6-2019')
    expect(rl6).toMatchObject({ role: 'binding', qualifier: 'office_maintained' })
    const other = await load.loadGraph(SECOND_AUSTRIAN, 'AT-9')
    expect(other.graph.relations.length).toBeGreaterThan(0)
    expect(other.graph.relations.some((relation) => relation.id === relationId)).toBe(false)
  })

  it('keeps a relation append-only, and refuses a platform relation to an office record', async () => {
    const [row] = await withPlatformAccess('chain spec relation', () =>
      db.execute<{ revision_id: string }>(sql`SELECT revision_id FROM knowledge_relation_revisions LIMIT 1`),
    )
    await expect(
      withPlatformAccess('chain spec update', () =>
        db.execute(sql`UPDATE knowledge_relation_revisions SET provision = 'x' WHERE revision_id = ${row.revision_id}`),
      ),
    ).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/permission denied/) }) })
    const officeWork = `work:office-${RUN}`
    await withTenant({ organizationId: AUSTRIAN }, () =>
      db.execute(sql`INSERT INTO knowledge_records (id, organization_id, type, created_by) VALUES (${officeWork}, ${AUSTRIAN}, 'work', ${AUTHOR})`),
    )
    const request = await store.insertChangeRequest({ title: `cross owner ${RUN}`, countryId: 'AT', createdBy: AUTHOR })
    await expect(
      store.platformTransaction(async (tx) => {
        const locked = await store.lockChangeRequest(tx, request)
        await store.insertProposedRecords(
          tx,
          locked!,
          wire.proposeRecordsBodySchema.parse({
            records: [
              {
                type: 'relation',
                key: `cross-${RUN}`,
                relationType: 'makes_binding',
                mode: 'declared',
                from: { type: 'work', key: 'wbtv' },
                to: { type: 'work', key: `office-${RUN}` },
              },
            ],
          }).records,
          { createdBy: AUTHOR, proposedBy: 'person' },
        )
      }),
    ).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/belongs to another owner/) }) })
  })
})
