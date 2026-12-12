import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { inboundMailParts, inboundMails, type InboundMailRow } from '@/lib/db/schema/inbound-mail'
import { ignoredCounts } from './filing-repository'
import { DAY_MS, mailErasable, select } from './sweep-sql'

export const RESTORE_WINDOW_MS = 7 * DAY_MS

const pastRestore = (cutoff: Date) => sql`p.ended_at < ${cutoff.toISOString()}::timestamptz`

export interface EndedPartBytes {
  partId: string
  mailId: string
  organizationId: string
  fileId: string
  held: boolean
}

export async function findEndedPartBytes(now: Date, limit: number): Promise<EndedPartBytes[]> {
  return select<EndedPartBytes>(sql`
    SELECT p.id AS "partId", p.mail_id AS "mailId", p.organization_id AS "organizationId",
           p.file_id AS "fileId", NOT (${mailErasable}) AS held
      FROM inbound_mail_parts p
      JOIN inbound_mails m ON m.id = p.mail_id
     WHERE p.state IN ('dismissed', 'expired') AND p.file_id IS NOT NULL AND p.erasure_deferred_at IS NULL
       AND ${pastRestore(new Date(now.getTime() - RESTORE_WINDOW_MS))}
     ORDER BY p.ended_at
     LIMIT ${limit}`)
}

const endedOrFiled = inArray(inboundMailParts.state, ['dismissed', 'expired', 'filed'])

export async function takeEndedPartBytes(part: { partId: string; fileId: string }, now: Date): Promise<boolean> {
  const rows = await select<{ id: string }>(sql`
    UPDATE inbound_mail_parts p
       SET file_id = NULL, filename = NULL, suggestion = NULL, suggestion_trace_id = NULL, updated_at = ${now.toISOString()}::timestamptz
      FROM inbound_mails m
     WHERE p.id = ${part.partId}::uuid AND m.id = p.mail_id
       AND p.state IN ('dismissed', 'expired') AND p.file_id = ${part.fileId}::uuid AND p.erasure_deferred_at IS NULL
       AND ${pastRestore(new Date(now.getTime() - RESTORE_WINDOW_MS))}
       AND ${mailErasable}
    RETURNING p.id`)
  return rows.length === 1
}

export async function returnEndedPartFile(part: { partId: string; fileId: string }, now: Date): Promise<void> {
  await getDb()
    .update(inboundMailParts)
    .set({ fileId: part.fileId, updatedAt: now })
    .where(and(eq(inboundMailParts.id, part.partId), isNull(inboundMailParts.fileId), endedOrFiled))
}

export async function deferPartErasure(partId: string, now: Date): Promise<void> {
  await getDb()
    .update(inboundMailParts)
    .set({ erasureDeferredAt: now, updatedAt: now })
    .where(and(eq(inboundMailParts.id, partId), endedOrFiled, isNull(inboundMailParts.erasureDeferredAt)))
}

export interface MailToSettle {
  id: string
  organizationId: string
  projectId: string
  held: boolean
}

export async function findMailsToSettle(now: Date, limit: number): Promise<MailToSettle[]> {
  const cutoff = new Date(now.getTime() - RESTORE_WINDOW_MS)
  return select<MailToSettle>(sql`
    SELECT m.id, m.organization_id AS "organizationId", m.project_id AS "projectId", NOT (${mailErasable}) AS held
      FROM inbound_mails m
     WHERE m.status = 'waiting'
       AND EXISTS (SELECT 1 FROM inbound_mail_parts p WHERE p.mail_id = m.id)
       AND NOT EXISTS (
         SELECT 1 FROM inbound_mail_parts p
          WHERE p.mail_id = m.id
            AND (p.state IN ('waiting', 'filing')
                 OR (p.state IN ('dismissed', 'expired') AND NOT ${pastRestore(cutoff)})))
     ORDER BY m.updated_at
     LIMIT ${limit}`)
}

export async function findMailRow(mailId: string): Promise<InboundMailRow | null> {
  const [row] = await getDb().select().from(inboundMails).where(eq(inboundMails.id, mailId)).limit(1)
  return row ?? null
}

const noHoldOnMail = sql`NOT legal_hold_blocks('project', ${inboundMails.projectId}::text, ${inboundMails.organizationId})
  AND (${inboundMails.senderUserId} IS NULL OR NOT legal_hold_blocks('user', ${inboundMails.senderUserId}, ${inboundMails.organizationId}))`

export async function settleEndedMail(mail: InboundMailRow, erasureDeferred: boolean, now: Date): Promise<boolean> {
  const rows = await getDb()
    .update(inboundMails)
    .set({
      status: 'settled',
      settledAt: now,
      senderAddress: null,
      senderName: null,
      subject: null,
      baseSubject: null,
      envelopeFrom: null,
      participants: [],
      participantDomains: [],
      notStaged: [],
      ignored: ignoredCounts(mail.notStaged, mail.ignored),
      ...(erasureDeferred
        ? { erasureDeferredAt: now }
        : { readFileId: null, ...(mail.originalMovePendingAt ? {} : { rawFileId: null }) }),
      updatedAt: now,
    })
    .where(
      and(
        eq(inboundMails.id, mail.id),
        eq(inboundMails.status, 'waiting'),
        sql`NOT EXISTS (SELECT 1 FROM ${inboundMailParts} p WHERE p.mail_id = ${inboundMails.id} AND p.state IN ('waiting', 'filing'))`,
        erasureDeferred ? undefined : noHoldOnMail,
      ),
    )
    .returning({ id: inboundMails.id })
  return rows.length === 1
}

export const SETTLED_KEEP_MS = 30 * DAY_MS
export const DROPPED_KEEP_MS = 30 * DAY_MS

const mailDeletable = (now: Date) => {
  const settledBefore = new Date(now.getTime() - SETTLED_KEEP_MS).toISOString()
  const droppedBefore = new Date(now.getTime() - DROPPED_KEEP_MS).toISOString()
  return sql`((m.status = 'settled' AND m.settled_at < ${settledBefore}::timestamptz
               AND NOT EXISTS (SELECT 1 FROM inbound_mail_parts p WHERE p.mail_id = m.id AND p.document_id IS NOT NULL))
           OR (m.status = 'dropped' AND m.received_at < ${droppedBefore}::timestamptz))
    AND m.raw_file_id IS NULL AND m.read_file_id IS NULL
    AND m.erasure_deferred_at IS NULL AND m.original_move_pending_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM inbound_mail_parts p WHERE p.mail_id = m.id AND p.file_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM inbound_mail_decisions d WHERE d.mail_id = m.id AND d.audited_at IS NULL)
    AND ${mailErasable}`
}

export async function findKeptMails(now: Date, limit: number): Promise<Array<{ id: string; organizationId: string }>> {
  return select<{ id: string; organizationId: string }>(sql`
    SELECT m.id, m.organization_id AS "organizationId" FROM inbound_mails m
     WHERE ${mailDeletable(now)}
     ORDER BY coalesce(m.settled_at, m.received_at)
     LIMIT ${limit}`)
}

export async function deleteKeptMails(ids: readonly string[], now: Date): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await select<{ id: string }>(sql`
    DELETE FROM inbound_mails m
     WHERE m.id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)}) AND ${mailDeletable(now)}
    RETURNING m.id`)
  return rows.map((row) => row.id)
}

export interface DeferredErasure {
  id: string
  kind: 'part' | 'mail'
  organizationId: string
  fileId: string | null
  readFile: string | null
  rawFile: string | null
  files: string[]
}

const erasableRaw = sql`CASE WHEN m.original_move_pending_at IS NULL THEN m.raw_file_id END`

export async function findReleasedErasures(limit: number): Promise<DeferredErasure[]> {
  const rows = await select<Omit<DeferredErasure, 'files'>>(sql`
    (SELECT p.id, 'part' AS kind, p.organization_id AS "organizationId",
            p.file_id AS "fileId", NULL::uuid AS "readFile", NULL::uuid AS "rawFile"
       FROM inbound_mail_parts p
       JOIN inbound_mails m ON m.id = p.mail_id
      WHERE p.erasure_deferred_at IS NOT NULL AND p.state IN ('filed', 'dismissed', 'expired') AND ${mailErasable}
      ORDER BY p.erasure_deferred_at
      LIMIT ${limit})
    UNION ALL
    (SELECT m.id, 'mail' AS kind, m.organization_id AS "organizationId",
            NULL::uuid AS "fileId", m.read_file_id AS "readFile", ${erasableRaw} AS "rawFile"
       FROM inbound_mails m
      WHERE m.erasure_deferred_at IS NOT NULL AND m.status IN ('settled', 'dropped') AND ${mailErasable}
      ORDER BY m.erasure_deferred_at
      LIMIT ${limit})`)
  return rows.map((row) => ({
    ...row,
    files: [row.fileId, row.readFile, row.rawFile].filter((id): id is string => id !== null),
  }))
}

export async function takeReleasedErasure(row: DeferredErasure, now: Date): Promise<boolean> {
  const at = now.toISOString()
  const rows = await select<{ id: string }>(
    row.kind === 'part'
      ? sql`
    UPDATE inbound_mail_parts p
       SET file_id = NULL, filename = NULL, suggestion = NULL, suggestion_trace_id = NULL,
           erasure_deferred_at = NULL, updated_at = ${at}::timestamptz
      FROM inbound_mails m
     WHERE p.id = ${row.id}::uuid AND m.id = p.mail_id
       AND p.erasure_deferred_at IS NOT NULL AND p.state IN ('filed', 'dismissed', 'expired')
       AND p.file_id IS NOT DISTINCT FROM ${row.fileId}::uuid
       AND ${mailErasable}
    RETURNING p.id`
      : sql`
    UPDATE inbound_mails m
       SET read_file_id = NULL, raw_file_id = CASE WHEN m.original_move_pending_at IS NULL THEN NULL ELSE m.raw_file_id END,
           erasure_deferred_at = NULL, updated_at = ${at}::timestamptz
     WHERE m.id = ${row.id}::uuid
       AND m.erasure_deferred_at IS NOT NULL AND m.status IN ('settled', 'dropped')
       AND m.read_file_id IS NOT DISTINCT FROM ${row.readFile}::uuid
       AND ${erasableRaw} IS NOT DISTINCT FROM ${row.rawFile}::uuid
       AND ${mailErasable}
    RETURNING m.id`,
  )
  return rows.length === 1
}

export async function returnReleasedErasure(row: DeferredErasure, kept: readonly string[], now: Date): Promise<void> {
  const keptFile = (id: string | null) => (id !== null && kept.includes(id) ? id : null)
  if (row.kind === 'part') {
    await getDb()
      .update(inboundMailParts)
      .set({ fileId: keptFile(row.fileId), erasureDeferredAt: now, updatedAt: now })
      .where(and(eq(inboundMailParts.id, row.id), isNull(inboundMailParts.fileId), isNull(inboundMailParts.erasureDeferredAt), endedOrFiled))
    return
  }
  await getDb()
    .update(inboundMails)
    .set({
      readFileId: keptFile(row.readFile),
      rawFileId: sql`COALESCE(${inboundMails.rawFileId}, ${keptFile(row.rawFile)}::uuid)`,
      erasureDeferredAt: now,
      updatedAt: now,
    })
    .where(and(eq(inboundMails.id, row.id), isNull(inboundMails.erasureDeferredAt), inArray(inboundMails.status, ['settled', 'dropped'])))
}

export async function takeStaleReceptionFile(row: { id: string; rawFileId: string }, before: Date): Promise<boolean> {
  const rows = await select<{ id: string }>(sql`
    UPDATE inbound_mails m SET raw_file_id = NULL
     WHERE m.id = ${row.id}::uuid AND m.status = 'receiving' AND m.updated_at < ${before.toISOString()}::timestamptz
       AND m.raw_file_id = ${row.rawFileId}::uuid AND ${mailErasable}
    RETURNING m.id`)
  return rows.length === 1
}

export async function returnStaleReceptionFile(row: { id: string; rawFileId: string }): Promise<void> {
  await getDb()
    .update(inboundMails)
    .set({ rawFileId: row.rawFileId })
    .where(and(eq(inboundMails.id, row.id), eq(inboundMails.status, 'receiving'), isNull(inboundMails.rawFileId)))
}

export interface StalledRaw {
  id: string
  rawFileId: string
  originalMovePendingAt: Date
}

export async function takeStalledMoveRaw(mail: StalledRaw, now: Date): Promise<boolean> {
  const rows = await select<{ id: string }>(sql`
    UPDATE inbound_mails m SET raw_file_id = NULL, original_move_pending_at = NULL, updated_at = ${now.toISOString()}::timestamptz
     WHERE m.id = ${mail.id}::uuid AND m.raw_file_id = ${mail.rawFileId}::uuid
       AND m.original_move_pending_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM mail_thread_entries e WHERE e.project_id = m.project_id AND e.inbound_mail_id = m.id)
       AND ${mailErasable}
    RETURNING m.id`)
  return rows.length === 1
}

export async function returnStalledMoveRaw(mail: StalledRaw, now: Date): Promise<void> {
  await getDb()
    .update(inboundMails)
    .set({ rawFileId: mail.rawFileId, originalMovePendingAt: mail.originalMovePendingAt, updatedAt: now })
    .where(and(eq(inboundMails.id, mail.id), isNull(inboundMails.rawFileId), isNull(inboundMails.originalMovePendingAt)))
}
