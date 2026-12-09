import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { v5 as uuidv5 } from 'uuid'
import { getDb } from '@/lib/db'
import { withPlatformAccess, withSystemReader } from '@/lib/db/tenant-context'
import { declareOrLeaveToReconcile } from '@/lib/documents/declare-changed'
import { statusesAccepting } from '@/lib/documents/reading-lifecycle'
import type { ReadingFailure } from '@/lib/documents/reading-failure'
import { FEEDBACK_HOME, projectHome } from './blobs'
import { FilesRefusal, files } from './client'
import type { Declaring } from './declaration'
import { homeOf, type Housed } from './home'

export const ADOPTED_AT_ONCE = 100
export const PROBED_AT_ONCE = 200
const PROBES_AT_A_TIME = 8
const NO_FILE: ReadingFailure = 'bytes_missing'

export const READ_BY_THE_SERVICE: Declaring = { readAgain: true, priority: 'bulk', spentAllowanceKeepsTheReading: true }

const FILE_IDS = '0d6f2a8e-5b1c-4e7a-9c3d-8f4b2a6e1d57'
const CHECK_VIOLATION = '23514'

type Housing = 'document itself' | 'its document' | 'its project' | 'feedback'

export interface ObjectStore {
  table: string
  key: string
  bucket: string
  file: string
  media: string
  housing: Housing
  heldAs?: 'one of many'
  clearedWithKey?: readonly string[]
  clearedWhenGone?: readonly string[]
  failsReadingWhenGone?: true
  declares?: true
}

export const STORES: readonly ObjectStore[] = [
  { table: 'bim_models', key: 'index_storage_key', bucket: `t.index_storage_bucket`, file: 'index_file_id', media: `'application/json'`, housing: 'its document', clearedWithKey: ['index_storage_bucket'], declares: true },
  { table: 'documents', key: 'storage_key', bucket: `t.storage_bucket`, file: 'file_id', media: `coalesce(t.content_type, 'application/octet-stream')`, housing: 'document itself', failsReadingWhenGone: true, declares: true },
  { table: 'document_versions', key: 'storage_key', bucket: `t.storage_bucket`, file: 'file_id', media: `coalesce(t.content_type, 'application/octet-stream')`, housing: 'its document', declares: true },
  { table: 'annotation_photos', key: 'storage_key', bucket: `t.bucket`, file: 'file_id', media: 't.content_type', housing: 'its document' },
  {
    table: 'annotation_photos',
    key: 'thumbnail_key',
    bucket: `t.bucket`,
    file: 'thumbnail_file_id',
    media: 't.thumbnail_content_type',
    housing: 'its document',
    clearedWhenGone: ['thumbnail_content_type', 'thumbnail_bytes'],
  },
  {
    table: 'annotation_viewpoints',
    key: 'snapshot_key',
    bucket: `t.bucket`,
    file: 'snapshot_file_id',
    media: 't.snapshot_type',
    housing: 'its document',
    clearedWhenGone: ['snapshot_type', 'snapshot_bytes'],
  },
  { table: 'product_feedback_images', key: 'storage_key', bucket: `t.bucket`, file: 'file_id', media: 't.content_type', housing: 'feedback' },
  { table: 'inbound_mails', key: 'raw_storage_key', bucket: `t.staging_bucket`, file: 'raw_file_id', media: `'message/rfc822'`, housing: 'its project' },
  { table: 'inbound_mails', key: 'read_storage_key', bucket: `t.staging_bucket`, file: 'read_file_id', media: `'application/json'`, housing: 'its project' },
  {
    table: 'inbound_mail_parts',
    key: 'storage_key',
    bucket: `(SELECT m.staging_bucket FROM inbound_mails m WHERE m.id = t.mail_id)`,
    file: 'file_id',
    media: 't.content_type',
    housing: 'its project',
    clearedWhenGone: ['filename', 'suggestion'],
  },
  {
    table: 'mail_thread_entries',
    key: 'original_storage_key',
    bucket: `t.original_bucket`,
    file: 'original_file_id',
    media: `'message/rfc822'`,
    housing: 'its project',
    clearedWithKey: ['original_bucket'],
    clearedWhenGone: ['original_sha256', 'original_bytes', 'original_scan_status'],
  },
  { table: 'mail_imports', key: 'staging_key', bucket: `t.staging_bucket`, file: 'part_file_ids', media: `'application/octet-stream'`, housing: 'its project', heldAs: 'one of many' },
]

export interface StoreProbe {
  store: string
  probed: number
  gone: number
  failed: number
  after: string | null
}

export interface StoreCount {
  store: string
  before: number
  moved: number
  gone: number
  erased: number
  failed: number
  after: number
}

type Held = {
  id: string
  organization_id: string
  key: string
  bucket: string | null
  media: string | null
  scope: Housed['scope'] | null
  project_id: string | null
  conversation_id: string | null
  owner_user_id: string | null
  document_id: string | null
}

const name = (store: ObjectStore): string => `${store.table}.${store.key}`

function waiting(store: ObjectStore): SQL {
  const file = sql.identifier(store.file)
  const empty = store.heldAs === 'one of many' ? sql`cardinality(t.${file}) = 0` : sql`t.${file} IS NULL`
  return sql`${empty} AND t.${sql.identifier(store.key)} IS NOT NULL`
}

function housingOf(store: ObjectStore): { columns: SQL; joined: SQL } {
  switch (store.housing) {
    case 'document itself':
      return { columns: sql`t.scope, t.project_id::text, t.conversation_id, t.owner_user_id, t.id::text AS document_id`, joined: sql`` }
    case 'its document':
      return {
        columns: sql`d.scope, d.project_id::text, d.conversation_id, d.owner_user_id, d.id::text AS document_id`,
        joined: sql`JOIN documents d ON d.id = t.document_id`,
      }
    case 'its project':
      return { columns: sql`NULL AS scope, t.project_id::text, NULL AS conversation_id, NULL AS owner_user_id, NULL AS document_id`, joined: sql`` }
    case 'feedback':
      return { columns: sql`NULL AS scope, NULL AS project_id, NULL AS conversation_id, NULL AS owner_user_id, NULL AS document_id`, joined: sql`` }
  }
}

function homeOfRow(store: ObjectStore, row: Held): string {
  if (store.housing === 'feedback') return FEEDBACK_HOME
  if (store.housing === 'its project') return projectHome(row.project_id ?? '')
  return homeOf({ scope: row.scope ?? 'project', projectId: row.project_id, conversationId: row.conversation_id, ownerUserId: row.owner_user_id })
}

async function counted(store: ObjectStore): Promise<number> {
  const table = sql.identifier(store.table)
  const [row] = await getDb().execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${table} t WHERE ${waiting(store)}`)
  return Number(row?.n ?? 0)
}

async function heldRows(store: ObjectStore, limit: number, after: string | null = null): Promise<Held[]> {
  const table = sql.identifier(store.table)
  const { columns, joined } = housingOf(store)
  const past = after ? sql`AND t.id > ${after}::uuid` : sql``
  return [
    ...(await getDb().execute<Held>(sql`
    SELECT t.id::text AS id, t.organization_id, t.${sql.identifier(store.key)} AS key, ${sql.raw(store.bucket)} AS bucket, ${sql.raw(store.media)} AS media, ${columns}
    FROM ${table} t ${joined}
    WHERE ${waiting(store)} ${past}
    ORDER BY t.id
    LIMIT ${limit}`)),
  ]
}

function cleared(columns: readonly string[]): SQL[] {
  return columns.map((named) => sql`${sql.identifier(named)} = NULL`)
}

function readingFailed(): SQL[] {
  const failing = sql`status IN (${sql.join(statusesAccepting('fail').map((status) => sql`${status}`), sql`, `)})`
  return [
    sql`error_message = CASE WHEN ${failing} THEN ${NO_FILE} ELSE error_message END`,
    sql`ingest_failure_category = CASE WHEN ${failing} THEN 'deterministic' ELSE ingest_failure_category END`,
    sql`ingest_retryable = CASE WHEN ${failing} THEN false ELSE ingest_retryable END`,
    sql`updated_at = CASE WHEN ${failing} THEN now() ELSE updated_at END`,
    sql`status = CASE WHEN ${failing} THEN 'failed' ELSE status END`,
  ]
}

function goneSets(store: ObjectStore): SQL[] {
  return [...cleared(store.clearedWhenGone ?? []), ...(store.failsReadingWhenGone ? readingFailed() : [])]
}

export async function settle(store: ObjectStore, row: Pick<Held, 'id' | 'key'>, fileId: string | null): Promise<void> {
  const table = sql.identifier(store.table)
  const key = sql.identifier(store.key)
  const file = sql.identifier(store.file)
  const held = store.heldAs === 'one of many' ? sql`ARRAY[${fileId}::uuid]` : sql`${fileId}::uuid`
  const sets = [
    sql`${key} = NULL`,
    ...cleared(store.clearedWithKey ?? []),
    ...(fileId ? [sql`${file} = ${held}`] : goneSets(store)),
  ]
  await getDb().execute(sql`UPDATE ${table} SET ${sql.join(sets, sql`, `)} WHERE id = ${row.id}::uuid AND ${key} = ${row.key}`)
}

function violatesACheck(error: unknown): boolean {
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
    if ((cause as { code?: string }).code === CHECK_VIOLATION) return true
  }
  return false
}

export function fileIdOf(organizationId: string, bucket: string | null, key: string): string {
  return uuidv5(`${organizationId}\0${bucket ?? ''}\0${key}`, FILE_IDS)
}

type Outcome = 'moved' | 'gone' | 'erased'

async function adopt(store: ObjectStore, row: Held): Promise<Outcome> {
  const fileId = fileIdOf(row.organization_id, row.bucket, row.key)
  const media = row.media ?? 'application/octet-stream'
  const adopted = { key: row.key, bucket: row.bucket, home: homeOfRow(store, row), contentType: media }
  const there = await files.adopt(row.organization_id, fileId, adopted)
  if (!there) {
    await settle(store, row, null)
    return 'gone'
  }
  try {
    await settle(store, row, fileId)
    return 'moved'
  } catch (error) {
    if (!violatesACheck(error)) throw error
  }
  await files.forgetFile(row.organization_id, fileId)
  await settle(store, row, null)
  return 'erased'
}

async function adoptStore(store: ObjectStore, batch: number, declared: Map<string, Set<string>>): Promise<StoreCount> {
  const count: StoreCount = { store: name(store), before: await counted(store), moved: 0, gone: 0, erased: 0, failed: 0, after: 0 }
  for (const row of await heldRows(store, batch)) {
    try {
      count[await adopt(store, row)] += 1
      if (store.declares && row.document_id) {
        declared.set(row.organization_id, (declared.get(row.organization_id) ?? new Set()).add(row.document_id))
      }
    } catch (error) {
      count.failed += 1
      console.error(`[files] ${name(store)} of row ${row.id} was not moved:`, error instanceof FilesRefusal ? error.message : error)
    }
  }
  count.after = await counted(store)
  return count
}

async function probed(row: Held): Promise<'there' | 'gone' | 'failed'> {
  try {
    return (await files.adoptable(row.organization_id, { key: row.key, bucket: row.bucket })) ? 'there' : 'gone'
  } catch (error) {
    if (!(error instanceof FilesRefusal)) throw error
    console.error(`[files] the old object of row ${row.id} could not be asked for:`, error.message)
    return 'failed'
  }
}

export function storeNamed(named: string): ObjectStore | null {
  return STORES.find((store) => name(store) === named) ?? null
}

export async function probeStoredObjects(store: ObjectStore, after: string | null, batch: number = PROBED_AT_ONCE): Promise<StoreProbe> {
  const rows = await withPlatformAccess('the switch to the file service: asking whether the objects rows still name by an old key are there', () =>
    heldRows(store, batch, after),
  )
  const probe: StoreProbe = { store: name(store), probed: rows.length, gone: 0, failed: 0, after: null }
  for (let at = 0; at < rows.length; at += PROBES_AT_A_TIME) {
    for (const outcome of await Promise.all(rows.slice(at, at + PROBES_AT_A_TIME).map(probed))) {
      if (outcome !== 'there') probe[outcome] += 1
    }
  }
  probe.after = rows.length === batch ? (rows.at(-1)?.id ?? null) : null
  return probe
}

export async function storedObjectsLeft(): Promise<StoreCount[]> {
  return withPlatformAccess('the switch to the file service: counting the rows whose bytes still lie under an old key', async () => {
    const counts: StoreCount[] = []
    for (const store of STORES) {
      const left = await counted(store)
      counts.push({ store: name(store), before: left, moved: 0, gone: 0, erased: 0, failed: 0, after: left })
    }
    return counts
  })
}

export async function adoptStoredObjects(batch: number = ADOPTED_AT_ONCE): Promise<StoreCount[]> {
  const declared = new Map<string, Set<string>>()
  const counts = await withPlatformAccess(
    'the switch to the file service: moving the bytes every row holds under an old key into a file of the service',
    async () => {
      const done: StoreCount[] = []
      for (const store of STORES) done.push(await adoptStore(store, batch, declared))
      return done
    },
  )
  for (const [organizationId, ids] of declared) {
    await withSystemReader(organizationId, 'ingestion-recovery', () =>
      declareOrLeaveToReconcile(organizationId, [...ids], 'the switch to the file service', READ_BY_THE_SERVICE),
    )
  }
  return counts
}
