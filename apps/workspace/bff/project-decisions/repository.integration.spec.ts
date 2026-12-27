/**
 * @vitest-environment node
 *
 * The decision log against a real Postgres through the restricted runtime role
 * (migration 0378, ADR-0234). `task db:test:rls` runs it.
 */
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { DecisionReader } from './reach'
import type { NewDecision } from './repository'

const embedder = vi.hoisted(() => ({ vectors: null as Record<string, number[]> | null, asked: [] as string[] }))
vi.mock('@/lib/upload-screening/service', () => ({ maskChatText: vi.fn(async (_organizationId: string, text: string) => ({ text: text.replaceAll('Huber', '[Name]') })) }))
vi.mock('@/lib/knowledge/embeddings', async (original) => ({
  ...(await original<typeof import('@/lib/knowledge/embeddings')>()),
  embedNotes: async (_organizationId: string | null, texts: string[]) => {
    embedder.asked.push(...texts)
    return embedder.vectors && texts.map((text) => ({ vector: embedder.vectors![text] ?? [0, 0, 1], fingerprint: 'test-embedder' }))
  },
}))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_decisions_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const LEAD = `user_lead_${STAMP}`
const JUNIOR = `user_junior_${STAMP}`
const ENGINEER = `user_engineer_${STAMP}`
const PAGE = { limit: 50, offset: 0 }

describe('the decision log suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('the decision log against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let repo: typeof import('./repository')
  let linked: typeof import('./linked-repository')
  let awaited: typeof import('./waiting-repository')
  let tables: typeof import('@/lib/db/schema/project-decisions')
  let projectId = ''
  let otherProjectId = ''

  const reader = (userId: string, more: Partial<DecisionReader> = {}): DecisionReader => ({ userId, leads: false, ...more })
  const lead = reader(LEAD, { leads: true })
  const scope = () => ({ organizationId: ORG, projectId })
  const as = <T>(organizationId: string, run: () => PromiseLike<T>) => context.withTenant({ organizationId, userId: LEAD }, run)
  const person = (userId: string) => ({ userId, source: 'app' as const })

  const confirmed = { status: 'confirmed' as const, confirmedBy: LEAD, confirmedAt: new Date(), askedUserId: LEAD }
  const waiting = { status: 'unconfirmed' as const, confirmedBy: null, confirmedAt: null, askedUserId: LEAD }
  const record = async (statement: string, values: Partial<NewDecision> = {}, replaces: string[] = [], by = lead) =>
    (await insert(statement, values, replaces, by)).row
  const insert = (statement: string, values: Partial<NewDecision> = {}, replaces: string[] = [], by = lead) =>
    repo.insertDecision(
      {
        organizationId: ORG, projectId, statement, question: null, folder: null, appliesTo: null, decidedByUserId: null, decidedByName: null,
        decidedOn: null, reason: null, internal: false, createdBy: LEAD, byAgent: false, ...waiting, ...values,
      },
      { sources: [], replaces, beside: [], reader: by, actor: person(LEAD) }
    )
  const standingOf = async (id: string) => (await repo.findDecision(scope(), id, lead))?.standing
  const statementsFor = async (who: DecisionReader) => (await repo.listDecisionRows(scope(), who, {}, PAGE)).map((row) => row.statement)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    db = (await import('@/lib/db')).getDb()
    context = await import('@/lib/db/tenant-context')
    repo = await import('./repository')
    linked = await import('./linked-repository')
    awaited = await import('./waiting-repository')
    tables = await import('@/lib/db/schema/project-decisions')
    const [one, other] = await Promise.all(
      ['one', 'other'].map((name) =>
        as(ORG, () =>
          db.execute<{ id: string }>(sql`insert into projects (organization_id, name, created_by, collection_name)
            values (${ORG}, ${name}, ${LEAD}, ${`proj_dec_${name}_${STAMP}`}) returning id`)
        )
      )
    )
    projectId = String([...one][0].id)
    otherProjectId = String([...other][0].id)
  })

  afterAll(async () => {
    if (projectId) await as(ORG, () => db.execute(sql`delete from projects where organization_id = ${ORG}`))
    vi.unstubAllEnvs()
  })

  it('numbers decisions recorded at the same moment without a gap or a double', async () => {
    const rows = await Promise.all(['Lärche', 'Flachdach', 'Holzfenster'].map((statement) => record(statement, confirmed)))
    expect(rows.map((row) => row.number).sort()).toEqual([1, 2, 3])
  })

  it('records once what is sent twice, and lets nobody reuse the id for another sentence', async () => {
    const id = randomUUID()
    const sent = await Promise.all([insert('Sockel: Sichtbeton', { ...confirmed, id }), insert('Sockel: Sichtbeton', { ...confirmed, id })])
    expect(sent.map((one) => one.repeated).sort()).toEqual([false, true])
    expect(new Set(sent.map((one) => one.row.number)).size).toBe(1)
    await expect(insert('Sockel: Putz', { ...confirmed, id })).rejects.toBeInstanceOf(repo.DecisionIdTakenError)
    await expect(insert('Sockel: Sichtbeton', { ...confirmed, id, createdBy: JUNIOR })).rejects.toBeInstanceOf(repo.DecisionIdTakenError)
  })

  it('leaves the earlier decision in force until the new one is confirmed', async () => {
    const earlier = await record('Boden: Eiche', confirmed)
    const later = await record('Boden: Terrazzo', waiting, [earlier.id])
    expect(await standingOf(earlier.id)).toBe('confirmed')
    expect(await repo.changeDecision(later, 'confirmed', person(LEAD), confirmed)).toBe(true)
    expect([await standingOf(earlier.id), await standingOf(later.id)]).toEqual(['replaced', 'confirmed'])
    expect((await repo.listDecisionRows(scope(), lead, { standing: 'replaced' }, PAGE)).map((row) => row.id)).toEqual([earlier.id])
    expect((await repo.listDecisionRows(scope(), lead, { standing: 'confirmed' }, PAGE)).map((row) => row.id)).not.toContain(earlier.id)
  })

  it('lets one about a part stand beside what covers more, and end only one about the same part', async () => {
    const whole = await record('Fassade: Putz', confirmed)
    await expect(record('Fassade Haus B: Klinker', { ...confirmed, appliesTo: 'Haus B' }, [whole.id])).rejects.toBeInstanceOf(repo.CoversMoreError)
    const part = await record('Fassade Haus B: Klinker', { ...confirmed, appliesTo: 'Haus B' })
    const next = await record('Fassade Haus B: Lärche', { ...confirmed, appliesTo: 'haus b' }, [part.id])
    expect([await standingOf(whole.id), await standingOf(part.id), await standingOf(next.id)]).toEqual(['confirmed', 'replaced', 'confirmed'])
    const all = await record('Fassade: überall Lärche', confirmed, [whole.id, next.id])
    expect([await standingOf(whole.id), await standingOf(next.id)]).toEqual(['replaced', 'replaced'])
    await expect(repo.changeDecision(all, 'corrected', person(LEAD), { appliesTo: 'Haus C' })).rejects.toBeInstanceOf(repo.CoversMoreError)
  })

  it('refuses to replace what nobody confirmed, what lies in another project, and in a circle', async () => {
    const open = await record('Heizung: offen', waiting)
    await expect(record('Heizung: Wärmepumpe', confirmed, [open.id])).rejects.toBeInstanceOf(repo.NothingToReplaceError)
    const elsewhere = await record('Anderswo', { ...confirmed, projectId: otherProjectId })
    await expect(record('Hier', confirmed, [elsewhere.id])).rejects.toBeInstanceOf(repo.NothingToReplaceError)
    const first = await record('Dach: Kies', confirmed)
    const second = await record('Dach: grün', confirmed, [first.id])
    const third = await record('Dach: Kies nun doch', confirmed, [second.id])
    await expect(
      repo.changeDecision(first, 'replaces_set', person(LEAD), {}, { replaced: { replaces: [third.id], reader: lead } })
    ).rejects.toBeInstanceOf(repo.ReplacementCircleError)
    expect((await repo.listDecisionRows(scope(), lead, {}, PAGE)).map((row) => row.statement)).not.toContain('Hier')
  })

  it('lets two decisions that replace each other at the same moment not both through', async () => {
    const [one, two] = await Promise.all([record('Lift links', confirmed), record('Lift rechts', confirmed)])
    const replace = (newer: typeof one, earlier: typeof one) =>
      repo.changeDecision(newer, 'replaces_set', person(LEAD), {}, { replaced: { replaces: [earlier.id], reader: lead } })
    const both = await Promise.allSettled([replace(one, two), replace(two, one)])
    expect(both.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('takes one of two changes made from the same reading, and keeps the wording from before', async () => {
    const row = await record('Brüstung 1,10', waiting)
    const both = await Promise.all([
      repo.changeDecision(row, 'corrected', person(JUNIOR), { statement: 'Brüstung 1,10 m' }),
      repo.changeDecision(row, 'corrected', person(LEAD), { statement: 'Brüstung 1,00 m' }),
    ])
    expect(both.filter(Boolean)).toHaveLength(1)
    const events = await repo.listDecisionEvents(ORG, row.id)
    expect(events.map((event) => [event.act, event.revision, event.before])).toEqual([
      ['recorded', 1, {}],
      ['corrected', 2, { fields: { statement: 'Brüstung 1,10' } }],
    ])
  })

  it('shows an internal decision to the people it names and to nobody else, whoever leads and wherever it lies', async () => {
    const secret = await record('Preisgrenze 1,2 Mio.', { ...waiting, askedUserId: ENGINEER, internal: true, folder: 'Kosten' })
    for (const who of [reader(ENGINEER), reader(LEAD)]) expect(await statementsFor(who)).toContain(secret.statement)
    const outside = [reader(JUNIOR), reader(JUNIOR, { leads: true }), { userId: null, leads: false }]
    for (const who of outside) {
      expect(await statementsFor(who)).not.toContain(secret.statement)
      expect(await repo.findDecision(scope(), secret.id, who)).toBeNull()
      expect((await repo.listDecisionFolders(scope(), who)).map(({ name }) => name)).not.toContain('Kosten')
    }
    expect(await repo.listDecisionFolders(scope(), reader(ENGINEER))).toContainEqual({ name: 'Kosten', holds: 0, unconfirmed: 1, open: 0, replaced: 0, outdated: 0 })
    const [all, theirs] = await Promise.all([repo.countDecisions(scope(), lead), repo.countDecisions(scope(), reader(JUNIOR))])
    expect(all.unconfirmed - theirs.unconfirmed).toBe(1)
  })

  it('tells of a hidden decision that replaces a public one without giving it away', async () => {
    const open = await record('Balkon wie geplant', confirmed)
    const hidden = await record('Balkon entfällt', { ...confirmed, internal: true }, [open.id])
    const around = await linked.replacementsAround(scope(), [open.id], reader(JUNIOR))
    expect(around.linked.get(hidden.id)?.readable).toBe(false)
    expect((await repo.findDecision(scope(), open.id, reader(JUNIOR)))?.standing).toBe('replaced')
    await expect(record('x', confirmed, [hidden.id], reader(JUNIOR))).rejects.toBeInstanceOf(repo.NothingToReplaceError)
  })

  it('tells nobody of an internal replacement that is not confirmed, nor of one that was denied', async () => {
    const open = await record('Garage bleibt', confirmed)
    const planned = await record('Garage entfällt', { ...waiting, internal: true }, [open.id])
    const seen = async (who: DecisionReader) => (await linked.replacementsAround(scope(), [open.id], who)).links.length
    expect([await seen(reader(JUNIOR)), await seen(lead)]).toEqual([0, 1])
    await repo.changeDecision(planned, 'denied', person(LEAD), { status: 'not_decided' })
    expect(await seen(lead)).toBe(0)
  })

  it('keeps a replaced decision the person editing may not read, and takes back the rest', async () => {
    const hidden = await record('Skonto 2 %', { ...confirmed, internal: true })
    const open = await record('Zahlung in 30 Tagen', confirmed)
    const both = await record('Zahlung in 14 Tagen', { ...confirmed, createdBy: JUNIOR }, [hidden.id, open.id])
    await repo.changeDecision(both, 'replaces_set', person(JUNIOR), {}, { replaced: { replaces: [], reader: reader(JUNIOR) } })
    expect([await standingOf(hidden.id), await standingOf(open.id)]).toEqual(['replaced', 'confirmed'])
  })

  it('leaves what was not decided to its author, the person asked and the lead', async () => {
    const row = await record('Lift ohne Glas', { ...waiting, createdBy: JUNIOR })
    await repo.changeDecision(row, 'denied', person(LEAD), { status: 'not_decided' })
    expect(await repo.findDecision(scope(), row.id, reader(ENGINEER))).toBeNull()
    expect((await repo.findDecision(scope(), row.id, reader(JUNIOR)))?.standing).toBe('not_decided')
    expect((await repo.findDecision(scope(), row.id, reader(ENGINEER, { leads: true })))?.standing).toBe('not_decided')
  })

  it('reminds nobody of what was sent back a moment ago, so that it is read first', async () => {
    const row = await record('Rinne in Zink', { ...waiting, askedUserId: ENGINEER, createdBy: JUNIOR })
    await repo.changeDecision(row, 'returned', person(ENGINEER), {})
    expect(await awaited.markReminded(row, '2027-01-04', 'Europe/Vienna')).toBe(false)
    const returned = await repo.findDecision(scope(), row.id, reader(JUNIOR))
    expect(returned?.returnedAt).not.toBeNull()
    expect(await awaited.markReminded(returned!, '2027-01-04', 'Europe/Vienna')).toBe(true)
    const asked = await repo.findDecision(scope(), row.id, reader(JUNIOR))
    expect(asked?.returnedAt).toBeNull()
    await repo.changeDecision(asked!, 'denied', person(ENGINEER), { status: 'not_decided' })
  })

  it('counts what waits for one person', async () => {
    const before = (await awaited.waitingDecisionsOf(scope(), ENGINEER)).waiting
    await record('Stütze 30/30', { ...waiting, askedUserId: ENGINEER })
    expect(await awaited.waitingDecisionsOf(scope(), ENGINEER)).toMatchObject({ waiting: before + 1, newest: [{ statement: 'Stütze 30/30' }, ...(before > 0 ? [expect.anything()] : [])].slice(0, 3) })
    expect(await awaited.waitingDecisionsOf(scope(), 'nobody')).toEqual({ waiting: 0, newest: [] })
  })

  it('refuses a confirmation nobody gave, one by the agent, and any change to the history', async () => {
    const row = await record('Klinker', waiting)
    const raw = (statement: ReturnType<typeof sql>) => as(ORG, () => db.execute(statement))
    await expect(raw(sql`update project_decisions set status = 'confirmed' where id = ${row.id}::uuid`)).rejects.toThrow()
    await expect(
      raw(sql`insert into project_decision_events (organization_id, decision_id, revision, act, actor_user_id, decision_source)
        values (${ORG}, ${row.id}::uuid, 9, 'confirmed', ${LEAD}, 'agent')`)
    ).rejects.toThrow()
    await expect(raw(sql`update project_decision_events set actor_user_id = 'x' where decision_id = ${row.id}::uuid`)).rejects.toThrow()
    await expect(raw(sql`delete from project_decision_events where decision_id = ${row.id}::uuid`)).rejects.toThrow()
    await expect(raw(sql`delete from project_decisions where id = ${row.id}::uuid`)).rejects.toThrow()
    await expect(raw(sql`update project_decision_sources set quote = 'x' where organization_id = ${ORG}`)).rejects.toThrow()
  })

  it('shows another office nothing and lets it write nothing', async () => {
    const [row] = await repo.listDecisionRows(scope(), lead, {}, PAGE)
    expect(await repo.findDecision({ organizationId: OTHER_ORG, projectId }, row.id, lead)).toBeNull()
    for (const table of [tables.projectDecisions, tables.projectDecisionEvents]) {
      expect(await as(OTHER_ORG, () => db.select().from(table).where(eq(table.organizationId, ORG)))).toEqual([])
    }
    await expect(record('fremd', { ...confirmed, organizationId: OTHER_ORG })).rejects.toThrow()
  })

  describe('what everybody in the project reads of it', () => {
    const shared = async (standing: 'confirmed' | 'open' | 'unconfirmed', near?: { vector: number[]; fingerprint: string }) =>
      (await import('./shared-log')).sharedDecisions(ORG, [otherProjectId], { standing, limit: 50, near })
    const inOther = (statement: string, values: Partial<NewDecision> = {}, replaces: string[] = []) => record(statement, { ...confirmed, projectId: otherProjectId, ...values }, replaces)

    it('holds what is in force, says which part a decision is about, and never an internal one', async () => {
      await inOther('Fassade in Klinker', { decidedOn: '2026-10-01', folder: 'Fassade' })
      const roof = await inOther('Dach in Blech', { decidedOn: '2026-09-01' })
      await inOther('Fassade in Lärche', { decidedOn: '2026-10-12', folder: 'Fassade', appliesTo: 'Haus B' })
      await inOther('Dach begrünt', { decidedOn: '2026-10-02' }, [roof.id])
      await inOther('Honorar pauschal', { internal: true, folder: 'Honorar' })
      const shown = (await shared('confirmed')).filter(({ statement }) => statement !== 'Anderswo')
      expect(shown.map(({ statement, day, appliesTo }) => [statement, day, appliesTo])).toEqual([
        ['Fassade in Lärche', '2026-10-12', 'Haus B'],
        ['Dach begrünt', '2026-10-02', null],
        ['Fassade in Klinker', '2026-10-01', null],
      ])
    })

    it('stands in the prompt by folder, what holds before what waits, names masked', async () => {
      const { buildDecisionLogBlock } = await import('./prompt-block')
      expect(await buildDecisionLogBlock(randomUUID(), ORG)).toBe('DECISION_LOG v2\n(nothing recorded yet)')
      await inOther('Huber wählt die Fliesen', waiting)
      for (const heating of ['Welche Heizung?', 'Welcher Boden?', 'Welcher Lift?', 'Welche Farbe?', 'Welches Tor?']) {
        await inOther(heating, { status: 'open', confirmedBy: null, confirmedAt: null, askedUserId: null, question: heating })
      }
      const block = (await buildDecisionLogBlock(otherProjectId, ORG)) ?? ''
      expect(block).toMatch(/\n4 hold, 1 not confirmed, 5 open, 1 replaced or outdated\./)
      expect(block).toContain('- [2 hold | 0 not confirmed | 0 open] "Fassade"')
      expect(block).toMatch(/- \[No\. \d+ \| holds \| folder Fassade \| only for Haus B \| 2026-10-12] "Fassade in Lärche"/)
      expect(block).toMatch(/- \[No\. \d+ \| not confirmed, does not hold yet \| [\d-]+] "\[Name] wählt die Fliesen"/)
      expect(block.match(/\| open question \|/g)).toHaveLength(4)
      expect(block.indexOf('Fassade in Klinker')).toBeLessThan(block.indexOf('open question'))
      expect(block).not.toMatch(/Honorar|Dach in Blech/)
    })

    it('is found by meaning once that is kept, and a corrected sentence is read anew', async () => {
      const { keepMeaningOf } = await import('./shared-log')
      const heating = await inOther('Luft-Wasser-Gerät im Keller')
      const fees = await inOther('Pauschale 40.000', { internal: true })
      const near = { vector: [1, 0, 0], fingerprint: 'test-embedder' }
      const relevanceOf = async (statement: string) => (await shared('confirmed', near)).find((one) => one.statement === statement)?.relevance

      embedder.vectors = { 'Luft-Wasser-Gerät im Keller': [1, 0, 0], 'Fernwärme im Keller': [0, 1, 0] }
      await Promise.all([heating, fees].map(({ id }) => keepMeaningOf(ORG, id)))
      expect((await shared('confirmed', near))[0]).toMatchObject({ statement: 'Luft-Wasser-Gerät im Keller', relevance: 1 })
      expect(embedder.asked).not.toContain('Pauschale 40.000')

      embedder.vectors = null
      await repo.changeDecision(heating, 'corrected', person(LEAD), { statement: 'Fernwärme im Keller' })
      expect(await relevanceOf('Fernwärme im Keller')).toBeNull()
      embedder.vectors = { 'Fernwärme im Keller': [0, 1, 0] }
      await keepMeaningOf(ORG, heating.id)
      expect(await relevanceOf('Fernwärme im Keller')).toBe(0)
      embedder.vectors = null
    })

    it('is listed by the words it holds, also inside a longer word', async () => {
      const sought = async (words: string) =>
        (await repo.listDecisionRows({ organizationId: ORG, projectId: otherProjectId }, lead, { words }, PAGE)).map((row) => row.statement)
      expect(await sought('LÄRCHE haus')).toEqual(['Fassade in Lärche'])
      expect(await sought('klinker fassade')).toEqual(['Fassade in Klinker'])
      expect(await sought('100%')).toEqual([])
    })
  })

  it('renames a folder for the whole project, one entry each, and leaves alone what the lead was never shown', async () => {
    const hiddenFrom = { internal: true, createdBy: ENGINEER, confirmedBy: ENGINEER, askedUserId: null }
    const [plain, hidden, unsorted, hiddenUnsorted] = [
      await record('Tür T1 in Eiche', { ...confirmed, folder: 'Tueren' }),
      await record('Tür T2 nach Angebot', { ...confirmed, folder: 'Tueren', ...hiddenFrom }),
      await record('Schwelle bleibt', confirmed),
      await record('Skonto für Türen', { ...confirmed, ...hiddenFrom }),
    ]
    const other = reader(JUNIOR, { leads: true })
    expect(await repo.moveFolder(scope(), other, person(JUNIOR), { from: 'Tueren', to: 'Türen' })).toBe(1)
    const folderOf = async (id: string) => (await repo.findDecision(scope(), id, reader(id === plain.id || id === unsorted.id ? JUNIOR : ENGINEER)))?.folder
    expect([await folderOf(plain.id), await folderOf(hidden.id)]).toEqual(['Türen', 'Türen'])
    expect((await repo.listDecisionEvents(ORG, plain.id)).map(({ act, before, revision }) => [act, before, revision])).toContainEqual(['corrected', { fields: { folder: 'Tueren' } }, 2])
    expect((await repo.countFoldersAcross(ORG, [projectId])).find(({ name }) => name === 'Türen')?.count).toBe(1)

    await repo.moveFolder(scope(), other, person(JUNIOR), { from: null, to: 'Rest' })
    expect([await folderOf(unsorted.id), await folderOf(hiddenUnsorted.id)]).toEqual(['Rest', null])
    await repo.moveFolder(scope(), other, person(JUNIOR), { from: 'Rest', to: null })
    expect(await folderOf(unsorted.id)).toBeNull()
  })

  it('goes with its project, history included', async () => {
    const gone = await record('Kurzlebig', { ...confirmed, projectId: otherProjectId })
    await as(ORG, () => db.execute(sql`delete from projects where id = ${otherProjectId}::uuid`))
    expect(await repo.listDecisionEvents(ORG, gone.id)).toEqual([])
  })
})
