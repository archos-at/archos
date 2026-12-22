/**
 * @vitest-environment node
 *
 * Which old states of a model the clean-up leaves alone, against a REAL Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/cad/states/issued-states.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GROUND, WALL, box, frame, piece } from './state.fixtures'
import { hashOf } from './state-hash'

const forgetBlobs = vi.fn(async (_organizationId: string, _ids: readonly string[]): Promise<string[]> => [])
vi.mock('@/lib/files/blobs', () => ({ forgetBlobs, readBlob: vi.fn(async () => null) }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_issued_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const ANNA = `user_${'A'.repeat(26)}`

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = new Date('2026-12-22T12:00:00Z')
const MONDAY = new Date('2025-12-15T09:00:00Z')
const hour = (count: number): Date => new Date(MONDAY.getTime() + count * HOUR)

interface Mail {
  at: Date
  trust?: 'member_verified' | 'external_verified'
  filename?: string
  organizationId?: string
  projectId?: string
}

describe.skipIf(!url)('states of a model that plans were issued from, against Postgres', () => {
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let repository: typeof import('./state-repository')
  let sweep: typeof import('./state-sweep')
  let projectId = ''
  let modelId = ''
  let documentId = ''

  const execute = async <T>(query: ReturnType<typeof sql>, organizationId = ORG): Promise<T[]> =>
    (await withTenant({ organizationId, userId: ANNA }, () => db.execute(query))) as unknown as T[]
  const only = async (query: ReturnType<typeof sql>, organizationId = ORG): Promise<string> => (await execute<{ id: string }>(query, organizationId))[0].id

  const projectOf = (organizationId = ORG): Promise<string> =>
    only(sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${organizationId}, 'Lindengasse', ${ANNA}, ${`c_${randomUUID()}`}) RETURNING id`, organizationId)

  async function fileNamed(filename: string): Promise<string> {
    return only(sql`INSERT INTO documents (organization_id, project_id, scope, filename, collection_name, created_by, status, file_id)
      VALUES (${ORG}, ${projectId}, 'project', ${filename}, ${projectId}, ${ANNA}, 'uploaded', ${randomUUID()}) RETURNING id`)
  }

  /** One state with one wall of its own, superseded as every version but the newest is. */
  async function stateAt(at: Date, length: number): Promise<string> {
    const wall = JSON.stringify(piece(WALL, { bodies: [box([0, 0, 0], [length, 0.3, 3])] }))
    const place = { organizationId: ORG, projectId, modelId }
    await repository.insertPieces(place, [{ hash: hashOf(wall), content: Buffer.from(wall) }], new Date(at.getTime() - 2 * DAY))
    await execute(sql`UPDATE document_versions SET state = 'superseded' WHERE document_id = ${documentId}`)
    const version = await only(sql`INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, origin, file_id, created_by)
      SELECT ${ORG}, ${documentId}, ${projectId}, coalesce(max(version_number), 0) + 1, 'published', 'upload', ${randomUUID()}, ${ANNA} FROM document_versions WHERE document_id = ${documentId} RETURNING id`)
    await execute(sql`UPDATE documents SET published_version_id = ${version} WHERE id = ${documentId}`)
    const claimed = await repository.claimState(place, ANNA, { contentHash: hashOf(`${length}`), frame: frame({ storeys: [GROUND] }), elements: { [WALL]: hashOf(wall) }, occasion: 'calm', message: null }, at)
    if (typeof claimed === 'string') throw new Error(claimed)
    await repository.landState(place, claimed.id, version)
    return claimed.id
  }

  async function mailed({ at, trust = 'member_verified', filename = 'EG_Grundriss.PDF', organizationId = ORG, projectId: into = projectId }: Mail): Promise<void> {
    const sent = at.toISOString()
    const thread = await only(sql`INSERT INTO mail_threads (organization_id, project_id, base_subject, locale, created_by) VALUES (${organizationId}, ${into}, 'Pläne', 'de', ${ANNA}) RETURNING id`, organizationId)
    const entry = await only(
      sql`INSERT INTO mail_thread_entries (organization_id, project_id, thread_id, source, inbound_mail_id, sent_at, received_at, heading, sender_trust, filed_by, filed_via)
        VALUES (${organizationId}, ${into}, ${thread}, 'inbound', ${randomUUID()}, ${sent}, ${sent}, ${randomUUID()}, ${trust}, ${ANNA}, 'app') RETURNING id`,
      organizationId
    )
    await execute(
      sql`INSERT INTO mail_thread_entry_attachments (organization_id, project_id, entry_id, position, filename, disposition, not_filed_reason) VALUES (${organizationId}, ${into}, ${entry}, 0, ${filename}, 'not_filed', 'dismissed')`,
      organizationId
    )
  }

  async function waitingMail(at: Date, filename: string): Promise<void> {
    const address = await only(sql`INSERT INTO inbound_mail_addresses (organization_id, project_id, token, created_by) VALUES (${ORG}, ${projectId}, 'planversand2', ${ANNA}) RETURNING id`)
    const mail = await only(sql`INSERT INTO inbound_mails (organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, raw_file_id, read_file_id, raw_scan_status, raw_scanned_at, sender_address, sender_trust, sender_reason, sender_user_id, sender_class, received_at, expires_at)
      VALUES (${ORG}, ${projectId}, ${address}, 'waiting', repeat('a', 64), 4096, ${randomUUID()}, ${randomUUID()}, 'clean', now(), 'anna@office.example', 'member_verified', 'dkim_pass', ${ANNA}, 'office_member', ${at.toISOString()}, now() + interval '30 days') RETURNING id`)
    await execute(sql`INSERT INTO inbound_mail_parts (organization_id, project_id, mail_id, position, kind, filename, content_type, size_bytes, sha256, file_id, state, scan_status, scanned_at)
      VALUES (${ORG}, ${projectId}, ${mail}, 1, 'attachment', ${filename}, 'application/acad', 2048, repeat('b', 64), ${randomUUID()}, 'waiting', 'clean', now())`)
  }

  const kept = async (): Promise<string[]> => (await execute<{ id: string }>(sql`SELECT id FROM cad_states WHERE model_id = ${modelId} ORDER BY created_at`)).map(({ id }) => id)
  const pieces = async (): Promise<number> => (await execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM cad_pieces WHERE project_id = ${projectId}`))[0].n

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    repository = await import('./state-repository')
    sweep = await import('./state-sweep')
    await execute(sql`INSERT INTO organizations (workos_organization_id, time_zone) VALUES (${ORG}, 'Pacific/Auckland')`)
  })
  beforeEach(async () => {
    forgetBlobs.mockReset().mockResolvedValue([])
    projectId = await projectOf()
    modelId = await only(sql`INSERT INTO cad_models (organization_id, project_id, name, created_by) VALUES (${ORG}, ${projectId}, 'Haus.pln', ${ANNA}) RETURNING id`)
    documentId = await fileNamed('Haus.ifc')
    await execute(sql`UPDATE cad_models SET document_id = ${documentId} WHERE id = ${modelId}`)
  })
  afterAll(() => vi.unstubAllEnvs())

  it('keeps the state a plan was mailed from through a year of clean-ups, with its elements and its file, and not the one beside it', async () => {
    const issued = await stateAt(hour(0), 5)
    const beside = await stateAt(hour(1), 6)
    const lastOfWeek = await stateAt(hour(2), 7)
    const newest = await stateAt(new Date(NOW.getTime() - HOUR), 8)
    await mailed({ at: hour(0.5) })
    const files = await execute<{ id: string; file_id: string }>(sql`SELECT s.id, v.file_id FROM cad_states s JOIN document_versions v ON v.id = s.version_id WHERE s.model_id = ${modelId}`)

    for (let day = 1; day <= 370; day += 41) await sweep.sweepCadStates(new Date(MONDAY.getTime() + day * DAY))
    await sweep.sweepCadStates(NOW)

    expect(await kept()).toEqual([issued, lastOfWeek, newest])
    expect(forgetBlobs.mock.calls.flatMap(([, ids]) => ids)).toEqual([files.find(({ id }) => id === beside)?.file_id])
    expect(await pieces()).toBe(3)
  })

  it('knows a mail that still waits to be filed, and not one from outside or without a plan', async () => {
    const states: string[] = []
    for (const at of [0, 1, 2, 3]) states.push(await stateAt(hour(at), 5 + at))
    const newest = await stateAt(NOW, 11)
    await waitingMail(hour(0.5), 'Schnitt.dwg')
    await mailed({ at: hour(1.5), trust: 'external_verified', filename: 'Statik.pdf' })
    await mailed({ at: hour(2.5), filename: 'signatur.png' })
    await sweep.sweepCadStates(NOW)
    expect(await kept()).toEqual([states[0], states[3], newest])
  })

  it('keeps the last state of the day an issued sheet prints, by the clock of the office, and not for a draft', async () => {
    await stateAt(new Date('2025-12-15T20:00:00Z'), 5)
    const evening = await stateAt(new Date('2025-12-16T10:30:00Z'), 6)
    await stateAt(new Date('2025-12-16T11:30:00Z'), 7)
    const lastOfWeek = await stateAt(new Date('2025-12-17T12:00:00Z'), 8)
    const newest = await stateAt(NOW, 9)
    const sheet = await fileNamed('EG_Grundriss.pdf')
    const revision = (number: number, state: string, day: string) =>
      execute(sql`INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, origin, file_id, created_by, title_block_code, title_block_issued_on)
        VALUES (${ORG}, ${sheet}, ${projectId}, ${number}, ${state}, 'upload', ${randomUUID()}, ${ANNA}, 'B', ${day})`)
    await revision(1, 'superseded', '2025-12-16')
    await revision(2, 'draft', '2025-12-17')
    await sweep.sweepCadStates(NOW)
    expect(await kept()).toEqual([evening, lastOfWeek, newest])
  })

  it('keeps nothing for what another project or another office mailed', async () => {
    await stateAt(hour(0), 5)
    const lastOfWeek = await stateAt(hour(1), 6)
    const newest = await stateAt(NOW, 7)
    await mailed({ at: hour(0.5), projectId: await projectOf() })
    await mailed({ at: hour(0.5), organizationId: OTHER_ORG, projectId: await projectOf(OTHER_ORG) })
    await sweep.sweepCadStates(NOW)
    expect(await kept()).toEqual([lastOfWeek, newest])
  })
})
