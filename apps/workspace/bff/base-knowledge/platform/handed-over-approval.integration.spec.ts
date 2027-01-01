/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/base-knowledge/platform/handed-over-approval.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserSession } from '@/lib/auth/types'
import type { FetchedPage } from './capture-fetch'

const fixed = vi.hoisted(() => ({ platformOrg: `org_platform_handed_${Date.now().toString(36)}` }))
const audit = vi.hoisted(() => ({ record: vi.fn(async (..._args: unknown[]) => undefined) }))
const reader = vi.hoisted(() => ({
  asked: [] as { entry: { id: string; claims: Record<string, unknown>; names: Record<string, string>; set_by_the_office: string[] }; sources: { quote: string; around: string }[] }[],
  answer: null as null | ((id: string) => object | null),
}))
const official = vi.hoisted(() => ({ pages: new Map<string, { text: string | null; sha256: string }>(), fetched: [] as string[] }))

vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: async () => true }))
vi.mock('@/lib/authz/platform', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/authz/platform')>()
  return {
    ...real,
    getPlatformOrganizationId: async () => fixed.platformOrg,
    requirePlatformPermission: async (session: { permissions?: string[] } | null, permission: string) => {
      if (!session?.permissions?.includes(permission)) throw new real.PlatformAccessDeniedError(`Platform permission required: ${permission}`)
    },
  }
})
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: audit.record }))
vi.mock('@/lib/filing/ask-agent', () => ({
  askAgent: async (_organizationId: string, _path: string, body: (typeof reader.asked)[number]) => {
    reader.asked.push(body)
    const data = reader.answer ? reader.answer(body.entry.id) : { verdict: 'follows', doubts: [], model: 'vendor/reader' }
    return data ? { data, error: null, traceId: 'trace_1' } : { data: null, error: 'llm_request_failed', traceId: null }
  },
}))
vi.mock('./indexing', () => ({ enqueueIndexRuns: async () => ({ enqueued: 0, failed: 0 }), enqueueDeindex: async () => 0, readIndexStatus: vi.fn() }))
vi.mock('./source-checks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./source-checks')>()),
  builtInSources: async () => [{ sourceKey: 'official', hosts: ['law.example.org'] }],
}))
vi.mock('./capture-fetch', async (importOriginal) => {
  const real = await importOriginal<typeof import('./capture-fetch')>()
  return {
    ...real,
    fetchSourcePage: async (_sourceId: string, url: string): Promise<FetchedPage> => {
      official.fetched.push(url)
      const page = official.pages.get(url)
      if (!page) throw new real.CaptureFetchError('the source answered HTTP 404', 502)
      return { url, finalUrl: url, contentType: 'text/html', bytes: 100, pages: null, note: null, retrievedAt: new Date().toISOString(), ...page }
    },
  }
})

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const REASON = 'The operator handed approvals of country law over to this agent.'
const PERMISSIONS = [
  'platform:settings:view',
  'platform:knowledge:write',
  'platform:knowledge:review',
  'platform:knowledge:approve_as_domain_expert',
  'platform:knowledge:approve_as_counsel',
  'platform:knowledge:approve_alone',
]
const SHA = 'a'.repeat(64)
const causeOf = (reason: RegExp) => (error: unknown) => reason.test(`${String(error)} ${String((error as { cause?: unknown }).cause ?? '')}`)

describe.skipIf(!url)('approving country law on a handed-over confirmation (ADR-0239)', () => {
  let service: typeof import('./service')
  let store: typeof import('./store')
  let comparison: typeof import('./source-comparison')
  let readings: typeof import('./reading-store')
  let secondRead: typeof import('./second-read')
  let captures: typeof import('./captures')
  let wire: typeof import('./wire')
  let transfer: typeof import('./release-transfer')
  let runAsActingSession: typeof import('@/lib/agent-api/acting-session').runAsActingSession

  const person = (name: string, permissions = PERMISSIONS) => {
    const userId = `user_${name}_${RUN}`
    return { userId, email: `${userId}@example.com`, organizationId: fixed.platformOrg, permissions } as unknown as UserSession
  }
  const owner = person('owner')
  const colleague = person('colleague')
  const alone = { decision: 'approve' as const, role: 'domain_expert' as const, override: { reason: REASON } }
  const handedOver = <T>(run: () => Promise<T>) => runAsActingSession(owner as never, run, 'agent', { decisionSource: 'handed_over', clientId: 'client_a' })
  const plainAgent = <T>(run: () => Promise<T>) => runAsActingSession(owner as never, run, 'agent', { clientId: 'client_a' })

  type Page = { basis: 'fetched' | 'operator_supplied'; host?: string; quote?: string }

  async function submitted(name: string, page: Page, by: UserSession = owner, also?: 'source' | 'text'): Promise<{ id: string; url: string }> {
    const id = await store.insertChangeRequest({ title: name, countryId: 'AT', createdBy: by.userId })
    const text = `Baugesetz ${name}, Fassung 2026. Behörde ist der Stadtsenat.`
    const pageUrl = `https://${page.host ?? 'law.example.org'}/${name}-${RUN}`
    await store.platformTransaction(async (tx) => {
      const capture = await captures.insertCapture(tx, {
        changeRequestId: id,
        basis: page.basis,
        sourceId: page.basis === 'fetched' ? 'official' : null,
        sourceOrigin: page.basis === 'fetched' ? 'built_in' : null,
        sourceRevisionId: null,
        url: pageUrl,
        finalUrl: page.basis === 'fetched' ? pageUrl : null,
        contentType: 'text/html',
        sha256: SHA,
        bytes: text.length,
        text,
        note: null,
        retrievedAt: new Date(),
        createdBy: by.userId,
        viaClient: null,
      })
      const record = wire.proposedRecordSchema.parse({
        type: 'work',
        key: `handed-${name}-${RUN}`,
        kind: 'guideline',
        title: `Baugesetz ${name}`,
        citations: [{ captureId: capture.captureId, quote: page.quote ?? `Baugesetz ${name}, Fassung 2026` }],
      })
      const request = await store.lockChangeRequest(tx, id)
      await store.insertProposedRecords(tx, request!, [record], { createdBy: by.userId, proposedBy: 'agent' })
      if (also === 'text') {
        const key = `handed-${name}-${RUN}`
        const edition = wire.proposedRecordSchema.parse({ type: 'edition', key, workKey: key, label: '2026', inForceFrom: '2026-01-01', citations: record.citations })
        const text = wire.proposedRecordSchema.parse({
          type: 'manifestation',
          key,
          editionKey: key,
          licenceClass: 'public_open',
          corpusFile: `${key}.pdf`,
          citations: record.citations,
        })
        await store.insertProposedRecords(tx, request!, [edition, text], { createdBy: by.userId, proposedBy: 'agent', pins: new Map([[`manifestation:${key}`, SHA]]) })
      }
      if (also === 'source') {
        await tx.execute(sql`INSERT INTO knowledge_records (id, country_id, type, created_by) VALUES (${`source:handed-${name}-${RUN}`}, 'AT', 'source', ${by.userId})`)
        await tx.execute(sql`
          INSERT INTO knowledge_revisions (revision_id, record_id, record_type, created_by, provenance, change_request_id)
          SELECT ${randomUUID()}::uuid, ${`source:handed-${name}-${RUN}`}, 'source', created_by, provenance, change_request_id FROM knowledge_revisions WHERE change_request_id = ${id}::uuid`)
      }
      await store.setChangeRequestStatus(tx, id, 'submitted', 'submittedAt')
    })
    return { id, url: pageUrl }
  }

  const verdicts = async (id: string, sourceChecked: boolean) => {
    const view = await service.getPlatformChangeRequest(owner, id)
    return view.revisions.flatMap((revision) =>
      revision.claims.map((claim) => ({ revisionId: revision.revisionId, claimPath: claim.path, decision: 'accepted' as const, sourceChecked })),
    )
  }
  const review = async (id: string, sourceChecked: boolean) => service.reviewPlatformChangeRequest(owner, id, await verdicts(id, sourceChecked))
  const approve = (id: string, body: Parameters<typeof service.decidePlatformChangeRequest>[2] = alone) => service.decidePlatformChangeRequest(owner, id, body)
  const rows = (table: string, id: string) =>
    store.platformTransaction((tx) => tx.execute<{ decision_source: string }>(sql`SELECT * FROM ${sql.identifier(table)} WHERE change_request_id = ${id}::uuid`))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    service = await import('./service')
    store = await import('./store')
    comparison = await import('./source-comparison')
    readings = await import('./reading-store')
    secondRead = await import('./second-read')
    captures = await import('./captures')
    wire = await import('./wire')
    transfer = await import('./release-transfer')
    runAsActingSession = (await import('@/lib/agent-api/acting-session')).runAsActingSession
  })
  beforeEach(() => {
    vi.stubEnv('KNOWLEDGE_SINGLE_OPERATOR', 'true')
    audit.record.mockClear()
    official.pages.clear()
    official.fetched.length = 0
    reader.asked.length = 0
    reader.answer = null
  })
  afterEach(() => vi.unstubAllEnvs())

  it('approves a record whose quote the platform fetched itself, and shows for whom and with which page it was compared', async () => {
    const { id, url: page } = await submitted('fetched', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    await expect(plainAgent(() => approve(id))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    await expect(handedOver(() => approve(id))).resolves.toMatchObject({ status: 'approved', approval: 'single' })

    const view = await service.getPlatformChangeRequest(owner, id)
    expect(view.approvals).toEqual([expect.objectContaining({ approver: owner.userId, decisionSource: 'handed_over', overrideReason: REASON })])
    expect(view.revisions.map((revision) => revision.agentApproval)).toEqual([
      { approvedFor: owner.userId, comparedWith: [{ sourceId: 'official', url: page, sha256: SHA, comparedAt: expect.any(String) }], readBy: { model: 'vendor/reader', readAt: expect.any(String) } },
    ])
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform.knowledge.change_request_approved_alone', metadata: expect.objectContaining({ decisionSource: 'handed_over', reason: REASON }) }),
    )
  })

  const DOUBT = { verdict: 'doubt', doubts: [{ claim: 'title', kind: 'contradicted', detail: 'Die Seite nennt ein anderes Gesetz.' }], model: 'vendor/reader' }

  it('approves nothing the second reader doubts, keeps the doubt for the person, and asks for no second opinion on the same entry', async () => {
    const { id } = await submitted('doubted', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    reader.answer = () => DOUBT
    const recordId = `work:handed-doubted-${RUN}`
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'READER_IN_DOUBT', details: { problems: [{ recordId, doubts: DOUBT.doubts }] } })
    expect(reader.asked).toEqual([
      expect.objectContaining({
        entry: expect.objectContaining({ id: recordId, claims: expect.objectContaining({ title: 'Baugesetz doubted' }) }),
        sources: [expect.objectContaining({ quote: 'Baugesetz doubted, Fassung 2026', around: expect.stringContaining('Behörde ist der Stadtsenat.') })],
      }),
    ])

    reader.answer = null
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'READER_IN_DOUBT' })
    expect(reader.asked).toHaveLength(1)
    expect(await rows('knowledge_approvals', id)).toHaveLength(0)
    const [revision] = (await service.getPlatformChangeRequest(owner, id)).revisions
    expect(revision?.readerDoubts).toEqual(DOUBT.doubts)

    await expect(service.decidePlatformChangeRequest(owner, id, { decision: 'approve', override: { reason: REASON } })).resolves.toMatchObject({ status: 'approved' })
  })

  it('keeps to a doubt when the same entry is proposed again in another request', async () => {
    const first = await submitted('again', { basis: 'fetched' })
    await plainAgent(() => review(first.id, false))
    reader.answer = () => DOUBT
    await expect(handedOver(() => approve(first.id))).rejects.toMatchObject({ code: 'READER_IN_DOUBT' })
    const second = await submitted('again', { basis: 'fetched' })
    await plainAgent(() => review(second.id, false))
    reader.answer = null
    await expect(handedOver(() => approve(second.id))).rejects.toMatchObject({ code: 'READER_IN_DOUBT' })
    expect(reader.asked).toHaveLength(1)
  })

  const readingOf = async (id: string, verdict: 'follows' | 'doubt', contentSha256: string) => {
    const [revision] = await store.platformTransaction((tx) => store.requestRevisions(tx, id))
    const reading = { revisionId: revision!.revisionId, contentSha256, verdict, doubts: verdict === 'doubt' ? (DOUBT.doubts as never) : [], model: 'vendor/reader', traceId: null }
    await store.platformTransaction((tx) => readings.insertReadings(tx, id, owner.userId, [reading]))
  }

  it('reads an entry again when what it names has changed since, and does not approve on the old reading', async () => {
    const { id } = await submitted('stale', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    await store.platformTransaction((tx) => comparison.requireAllCompared(tx, id, owner.userId))
    await readingOf(id, 'follows', SHA)
    await expect(store.platformTransaction((tx) => secondRead.requireAllRead(tx, id))).rejects.toMatchObject({ code: 'READING_GOES_ON' })
    await expect(handedOver(() => approve(id))).resolves.toMatchObject({ status: 'approved' })
    expect(reader.asked).toHaveLength(1)
    expect(await rows('knowledge_source_readings', id)).toHaveLength(2)
  })

  it('keeps a doubt that arrives after another reading of the same entry found none', async () => {
    const { id } = await submitted('overlap', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    await readingOf(id, 'follows', SHA)
    await readingOf(id, 'doubt', SHA)
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'READER_IN_DOUBT' })
    await expect(
      store.platformTransaction((tx) => store.insertApproval(tx, { changeRequestId: id, approver: owner.userId, role: 'domain_expert', decisionSource: 'handed_over', overrideReason: REASON })),
    ).rejects.toSatisfy(causeOf(/without a doubt/))
    expect(reader.asked).toHaveLength(0)
  })

  it('approves nothing while the reader does not answer, and stores nothing of it', async () => {
    const { id } = await submitted('silent', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    for (const answer of [() => null, () => ({ ...DOUBT, doubts: [] }), () => ({ ...DOUBT, verdict: 'follows' })]) {
      reader.answer = answer
      await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'NOT_READ' })
    }
    expect(await rows('knowledge_source_readings', id)).toHaveLength(0)
    expect(await rows('knowledge_approvals', id)).toHaveLength(0)
  })

  it('leaves to the person an entry whose quotes are too short to carry it', async () => {
    const { id } = await submitted('short', { basis: 'fetched', quote: 'Baugesetz short, Fassung' })
    await plainAgent(() => review(id, false))
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'SOURCE_NOT_CONFIRMED', details: { problems: [expect.objectContaining({ detail: expect.stringMatching(/fewer than 4 words/) })] } })
    expect(reader.asked).toHaveLength(0)
  })

  it('fetches a pasted page again before it counts as checked, and approves only after that', async () => {
    const { id, url: page } = await submitted('pasted', { basis: 'operator_supplied' })
    await plainAgent(() => review(id, false))
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'SOURCE_NOT_CONFIRMED' })
    expect(await rows('knowledge_approvals', id)).toHaveLength(0)

    official.pages.set(page, { text: 'Kundmachung: Baugesetz pasted, Fassung 2026, in Kraft.', sha256: 'b'.repeat(64) })
    await handedOver(() => review(id, true))
    expect(official.fetched).toEqual([page])
    expect((await rows('knowledge_review_decisions', id)).filter((row) => row.decision_source === 'handed_over').length).toBeGreaterThan(0)
    await handedOver(() => approve(id))
    const [revision] = (await service.getPlatformChangeRequest(owner, id)).revisions
    expect(revision?.agentApproval?.comparedWith).toEqual([expect.objectContaining({ url: page, sha256: 'b'.repeat(64) })])
  })

  it.each([
    ['is on no official source', { basis: 'operator_supplied', host: 'blog.example.net' }, null, /no official source/],
    ['no longer answers', { basis: 'operator_supplied' }, null, /could not be fetched again/],
    ['does not hold the quote', { basis: 'operator_supplied' }, { text: 'Etwas ganz anderes steht hier.', sha256: SHA }, /does not hold the quoted words/],
    ['answers no text', { basis: 'operator_supplied' }, { text: null, sha256: SHA }, /no text/],
  ] as const)('records no source check for a page that %s', async (label, page, answer, detail) => {
    const { id, url: pageUrl } = await submitted(`bad${label.length}`, page)
    if (answer) official.pages.set(pageUrl, answer)
    const refused = await handedOver(() => review(id, true)).catch((error: unknown) => error)
    expect(refused).toMatchObject({ code: 'SOURCE_NOT_CONFIRMED', details: { problems: [expect.objectContaining({ detail: expect.stringMatching(detail) })] } })
    expect(await rows('knowledge_review_decisions', id)).toHaveLength(0)
    expect(await rows('knowledge_source_comparisons', id)).toHaveLength(0)
  })

  it('confirms an attached text only by its bytes at the official address', async () => {
    const { id, url: page } = await submitted('text', { basis: 'operator_supplied' }, owner, 'text')
    const words = 'Baugesetz text, Fassung 2026'
    official.pages.set(page, { text: words, sha256: 'c'.repeat(64) })
    const refused = await handedOver(() => review(id, true)).catch((error: unknown) => error)
    expect(refused).toMatchObject({ details: { problems: [{ recordId: `manifestation:handed-text-${RUN}`, detail: expect.stringMatching(/bytes are at no official address/) }] } })

    official.pages.set(page, { text: words, sha256: SHA })
    await handedOver(() => review(id, true))
    expect(await rows('knowledge_source_comparisons', id)).toHaveLength(4)
  })

  it('takes a comparison back when its source is rolled back, and counts no source whose second review is due', async () => {
    const release = await submitted('source-of', { basis: 'fetched' }, owner, 'source')
    await review(release.id, false)
    await approve(release.id)
    const { id } = await submitted('withdrawn', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    const recordId = `source:handed-source-of-${RUN}`
    const run = <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => store.platformTransaction((tx) => tx.execute<T>(query))
    const [source] = await run<{ revision_id: string }>(sql`SELECT revision_id FROM knowledge_revisions WHERE record_id = ${recordId}`)
    const move = (action: 'publish' | 'rollback', from: string | null, to: string | null) => run(sql`
      INSERT INTO knowledge_release_moves (record_id, channel, action, from_revision_id, to_revision_id, change_request_id, released_by, decision_source)
      VALUES (${recordId}, 'stable', ${action}, ${from}::uuid, ${to}::uuid, ${release.id}::uuid, 'x', 'app')`)
    const uncompared = async () => (await run<{ uncompared: boolean }>(sql`SELECT knowledge_sources_uncompared(${id}::uuid) AS uncompared`))[0]?.uncompared

    const [cited] = await run<{ revision_id: string; capture_id: string }>(sql`
      SELECT revision_id, provenance #>> '{citations,0,captureId}' AS capture_id FROM knowledge_revisions WHERE change_request_id = ${id}::uuid`)
    await run(sql`INSERT INTO knowledge_source_comparisons (id, change_request_id, revision_id, capture_id, source_id, source_revision_id, url, sha256, passages, compared_at, created_by)
      VALUES (gen_random_uuid(), ${id}::uuid, ${cited!.revision_id}::uuid, ${cited!.capture_id}::uuid, ${recordId.slice('source:'.length)}, ${source!.revision_id}::uuid, 'https://law.example.org/x', ${SHA}, '[]'::jsonb, now(), 'x')`)
    expect(await uncompared()).toBe(true)
    await move('publish', null, source!.revision_id)
    expect(await uncompared()).toBe(false)
    const whileDue = await store
      .platformTransaction(async (tx) => {
        await tx.execute(sql`UPDATE knowledge_change_requests SET second_review = 'due' WHERE id = ${release.id}::uuid`)
        const [row] = await tx.execute<{ uncompared: boolean }>(sql`SELECT knowledge_sources_uncompared(${id}::uuid) AS uncompared`)
        throw Object.assign(new Error('undone'), { uncompared: row?.uncompared })
      })
      .catch((error: { uncompared?: boolean }) => error.uncompared)
    expect(whileDue).toBe(true)
    await run(sql`UPDATE knowledge_change_requests SET status = 'published', published_at = now() WHERE id = ${release.id}::uuid`)
    await move('rollback', source!.revision_id, null)
    expect(await uncompared()).toBe(true)
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'SOURCE_NOT_CONFIRMED', details: { problems: [expect.objectContaining({ detail: expect.stringMatching(/no longer counts as official/) })] } })
  })

  it('leaves to the person what registers a source, a rejection, another role and an approval without its reason', async () => {
    const source = await submitted('registers', { basis: 'fetched' }, owner, 'source')
    await store.platformTransaction((tx) =>
      tx.execute(sql`INSERT INTO knowledge_review_decisions (id, change_request_id, revision_id, claim_path, decision, reviewer, decision_source)
        SELECT gen_random_uuid(), change_request_id, revision_id, 'title', 'accepted', 'x', 'agent' FROM knowledge_revisions WHERE change_request_id = ${source.id}::uuid AND record_type = 'work'`),
    )
    await plainAgent(() => review(source.id, false))
    await expect(handedOver(() => approve(source.id))).rejects.toMatchObject({ code: 'SOURCE_NOT_CONFIRMED' })

    const { id } = await submitted('others', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    await expect(handedOver(() => approve(id, { decision: 'reject' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    await expect(handedOver(() => approve(id, { ...alone, role: 'counsel' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    await expect(handedOver(() => approve(id, { decision: 'approve' }))).rejects.toThrow(/override/)
    expect(await rows('knowledge_approvals', id)).toHaveLength(0)
  })

  it('stays an approval given alone when a colleague wrote the records, and leaves the second review to a person', async () => {
    vi.stubEnv('KNOWLEDGE_SINGLE_OPERATOR', '')
    const { id } = await submitted('theirs', { basis: 'fetched' }, colleague)
    await expect(handedOver(() => approve(id))).rejects.toThrow(/not accepted/)
    await plainAgent(() => review(id, false))
    await expect(handedOver(() => approve(id))).resolves.toMatchObject({ status: 'approved', approval: 'single', secondReview: 'due' })
    await expect(handedOver(() => approve(id))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    await expect(handedOver(() => approve(id, { decision: 'approve' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    await expect(handedOver(() => review(id, true))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    await expect(approve(id, { decision: 'approve' })).resolves.toMatchObject({ secondReview: 'confirmed' })
  })

  it('holds in the database: no handed-over approval without its comparisons and readings, no handed-over verdict that checked nothing', async () => {
    const { id } = await submitted('backstop', { basis: 'fetched' })
    const insert = (overrideReason?: string) =>
      store.platformTransaction((tx) => store.insertApproval(tx, { changeRequestId: id, approver: owner.userId, role: 'domain_expert', decisionSource: 'handed_over', overrideReason }))
    await expect(insert(REASON)).rejects.toSatisfy(causeOf(/compared with its official source/))
    const [first] = await verdicts(id, true)
    await expect(
      store.platformTransaction((tx) => store.insertReviewDecisions(tx, id, { by: owner.userId, decisionSource: 'handed_over' }, [first!])),
    ).rejects.toSatisfy(causeOf(/source check with its comparison/))

    const [revision] = await store.platformTransaction((tx) => store.requestRevisions(tx, id))
    await store.platformTransaction((tx) => comparison.requireAllCompared(tx, id, owner.userId))
    await expect(insert(REASON)).rejects.toSatisfy(causeOf(/without a doubt/))
    const read = (verdict: string, doubts: string) =>
      store.platformTransaction((tx) =>
        tx.execute(sql`INSERT INTO knowledge_source_readings (revision_id, change_request_id, content_sha256, verdict, doubts, model, created_by)
          VALUES (${revision!.revisionId}::uuid, ${id}::uuid, ${SHA}, ${verdict}, ${doubts}::jsonb, 'vendor/reader', 'x')`),
      )
    await expect(read('follows', '[{"claim":"title"}]')).rejects.toSatisfy(causeOf(/verdict_known/))
    await expect(read('doubt', '[]')).rejects.toSatisfy(causeOf(/verdict_known/))
    await read('doubt', '[{"claim":"title"}]')
    await expect(insert(REASON)).rejects.toSatisfy(causeOf(/without a doubt/))
  })

  it('holds in the database: every citation of an entry needs its own comparison', async () => {
    const id = await store.insertChangeRequest({ title: 'two pages', countryId: 'AT', createdBy: owner.userId })
    const page = (name: string) =>
      store.platformTransaction((tx) =>
        captures.insertCapture(tx, {
          changeRequestId: id,
          basis: 'fetched',
          sourceId: 'official',
          sourceOrigin: 'built_in',
          sourceRevisionId: null,
          url: `https://law.example.org/${name}`,
          finalUrl: null,
          contentType: 'text/html',
          sha256: SHA,
          bytes: 4,
          text: name,
          note: null,
          retrievedAt: new Date(),
          createdBy: owner.userId,
          viaClient: null,
        }),
      )
    const [first, second] = [await page('first'), await page('second')]
    const record = wire.proposedRecordSchema.parse({
      type: 'work',
      key: `two-pages-${RUN}`,
      kind: 'guideline',
      title: 'Two pages',
      citations: [first, second].map(({ captureId }, index) => ({ captureId, quote: ['first', 'second'][index] })),
    })
    await store.platformTransaction(async (tx) => store.insertProposedRecords(tx, (await store.lockChangeRequest(tx, id))!, [record], { createdBy: owner.userId, proposedBy: 'agent' }))
    const [revision] = await store.platformTransaction((tx) => store.requestRevisions(tx, id))
    const uncompared = async () => {
      const [row] = await store.platformTransaction((tx) =>
        tx.execute<{ uncompared: boolean }>(sql`SELECT knowledge_revision_uncompared(${revision!.revisionId}::uuid) AS uncompared`),
      )
      return row?.uncompared
    }
    const compare = (captureId: string) =>
      store.platformTransaction((tx) =>
        tx.execute(sql`INSERT INTO knowledge_source_comparisons (id, change_request_id, revision_id, capture_id, source_id, source_revision_id, url, sha256, passages, compared_at, created_by)
          VALUES (gen_random_uuid(), ${id}::uuid, ${revision!.revisionId}::uuid, ${captureId}::uuid, 'official', null, 'https://law.example.org/x', ${SHA}, '[]'::jsonb, now(), 'x')`),
      )

    const verdict = { revisionId: revision!.revisionId, claimPath: 'title', decision: 'accepted' as const, sourceChecked: true }
    const decide = () => store.platformTransaction((tx) => store.insertReviewDecisions(tx, id, { by: owner.userId, decisionSource: 'handed_over' }, [verdict]))

    await compare(first.captureId)
    expect(await uncompared()).toBe(true)
    await expect(decide()).rejects.toSatisfy(causeOf(/source check with its comparison/))
    await compare(second.captureId)
    expect(await uncompared()).toBe(false)
    await decide()
  })

  it('names the agent’s approvals in the exported release, and shows them where it is carried to', async () => {
    const { id, url: page } = await submitted('exported', { basis: 'fetched' })
    await plainAgent(() => review(id, false))
    await handedOver(() => approve(id))
    await service.publishPlatformChangeRequest(owner, id, { channel: 'preview' })
    await service.publishPlatformChangeRequest(owner, id, { channel: 'stable' })
    const bundle = await transfer.exportCountryRelease(owner, 'AT')
    expect(bundle.agentApproved).toContainEqual({ recordId: `work:handed-exported-${RUN}`, comparedWith: [expect.objectContaining({ url: page, sha256: SHA })], readBy: { model: 'vendor/reader', readAt: expect.any(String) } })
    const { releaseBundleSchema } = await import('./release-wire')
    expect(releaseBundleSchema.safeParse(bundle).success).toBe(true)
    expect(bundle.format).toBe('knowledge-release/2')
    expect(releaseBundleSchema.safeParse({ ...bundle, format: 'knowledge-release/1' }).success).toBe(false)

    const own = `work:handed-exported-${RUN}`
    const records = bundle.records.filter((record) => record.type === 'work' && `work:${record.key}` === own)
    const cited = new Set(records.flatMap((record) => record.citations.map((citation) => citation.captureId)))
    const carried = await transfer.importReleaseAs(
      'system:carry',
      { bundle: { ...bundle, records, captures: bundle.captures.filter((capture) => cited.has(capture.captureId)), texts: [], requires: [] } },
      { proposedBy: 'agent', carriedFrom: { sha256: SHA, sourceDeployment: 'dev', sourceSeq: 1, promotion: 'test' } },
    )
    const there = await service.getPlatformChangeRequest(owner, carried.changeRequestId)
    expect(there.revisions.map((revision) => revision.agentApproval)).toEqual([{ approvedFor: null, comparedWith: [expect.objectContaining({ url: page })], readBy: expect.objectContaining({ model: 'vendor/reader' }) }])

    await store.platformTransaction(async (tx) => {
      const request = await store.lockChangeRequest(tx, carried.changeRequestId)
      const changed = { ...records[0]!, title: 'Baugesetz exported, geändert' } as (typeof records)[number]
      await store.insertProposedRecords(tx, request!, [changed], { createdBy: owner.userId, proposedBy: 'person' })
    })
    const [changed] = (await service.getPlatformChangeRequest(owner, carried.changeRequestId)).revisions
    expect(changed?.agentApproval).toBeNull()
  })
})
