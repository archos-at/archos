import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from '@/lib/api/errors'
import { getPlatformOrganizationId } from '@/lib/authz/platform'
import { askAgent } from '@/lib/filing/ask-agent'
import type { ReaderDoubt } from '@/lib/db/schema/knowledge-records'
import type { Tx } from '../store/repository'
import { comparedPassagesOf } from './comparison-store'
import { type ReaderInput, readerInput } from './reader-input'
import { stringsIn } from './record-names'
import { doubtsAboutTheSame, doubtsIn, insertReadings, type Reading, readingsOf } from './reading-store'
import { requireAllCompared } from './source-comparison'
import { bodiesNamed, findChangeRequest, platformTransaction, reviewedRevisions } from './store'

export const ENTRIES_READ_PER_CALL = 12
const READING_TIMEOUT_MS = 100_000

const answerSchema = z.object({
  verdict: z.enum(['follows', 'doubt']).nullable(),
  doubts: z.array(
    z.object({
      claim: z.string(),
      kind: z.enum(['contradicted', 'not_stated', 'words_not_found', 'no_verdict', 'quote_too_little', 'left_out']),
      detail: z.string(),
    }),
  ),
  model: z.string().nullish(),
  error: z.string().nullish(),
  trace_id: z.string().nullish(),
})

interface Unread {
  revisionId: string
  recordId: string
  input: ReaderInput
  contentSha256: string
}

interface Doubted {
  recordId: string
  doubts: ReaderDoubt[]
}

const FOR_A_PERSON = 'Tell the person: they decide this change request under Platform → Countries, where each doubt stands beside its entry.'

function refuseDoubted(doubted: readonly Doubted[]): never {
  throw new ApiError(
    409,
    'READER_IN_DOUBT',
    `The second reader could not see ${doubted.length} record(s) follow from their source (${doubted.slice(0, 5).map((one) => one.recordId).join(', ')}), so nothing was approved.`,
    { problems: doubted.slice(0, 50), hint: `${FOR_A_PERSON} Proposing the same entry again brings the same answer.` },
  )
}

async function unreadOf(tx: Tx, requestId: string): Promise<{ unread: Unread[]; doubted: Doubted[] }> {
  const [revisions, passages, readings] = await Promise.all([reviewedRevisions(tx, requestId), comparedPassagesOf(tx, requestId), readingsOf(tx, requestId)])
  const doubted = revisions.flatMap(({ revisionId, recordId }) => {
    const doubts = doubtsIn(readings.get(revisionId))
    return doubts.length > 0 ? [{ recordId, doubts }] : []
  })
  const bodies = await bodiesNamed(tx, requestId, revisions.flatMap((revision) => stringsIn(revision.claims.map((claim) => claim.value))))
  const entries = revisions.map((revision): Unread => {
    const input = readerInput(revision, passages.get(revision.revisionId) ?? [], bodies)
    return { revisionId: revision.revisionId, recordId: revision.recordId, input, contentSha256: createHash('sha256').update(JSON.stringify(input)).digest('hex') }
  })
  const unread = entries.filter((entry) => !readings.get(entry.revisionId)?.some((reading) => reading.contentSha256 === entry.contentSha256))
  return { unread, doubted }
}

/** In the approving transaction: each entry was read as it stands now, with the names its ids have now, and nobody doubted it meanwhile. */
export async function requireAllRead(tx: Tx, requestId: string): Promise<void> {
  const { unread, doubted } = await unreadOf(tx, requestId)
  if (doubted.length > 0) refuseDoubted(doubted)
  if (unread.length > 0) {
    throw new ApiError(409, 'READING_GOES_ON', `${unread.length} record(s) changed in what they name since the second reader read them. Nothing is approved yet.`, {
      hint: 'Send the same approval again, with a fresh idempotencyKey: they are read anew.',
    })
  }
}

async function read(organizationId: string, requestId: string, entry: Unread): Promise<Reading | { recordId: string; failure: string }> {
  const answered = await askAgent(organizationId, '/v1/source-reading', { ...entry.input, request_id: requestId }, answerSchema, READING_TIMEOUT_MS)
  const { verdict, doubts, model } = answered.data ?? {}
  if (!verdict || !doubts || !model || (verdict === 'follows') !== (doubts.length === 0)) {
    return { recordId: entry.recordId, failure: answered.error ?? 'response_malformed' }
  }
  return { revisionId: entry.revisionId, contentSha256: entry.contentSha256, verdict, doubts, model, traceId: answered.traceId }
}

async function awaitsApproval(tx: Tx, requestId: string): Promise<boolean> {
  const revisions = await reviewedRevisions(tx, requestId)
  return revisions.every((revision) => revision.claims.every((claim) => claim.decision === 'accepted'))
}

/** Before a handed-over approval: every entry compared with its source, then read by a model that did not write it. Refuses at the first doubt. */
export async function readBeforeApproval(requestId: string, by: string): Promise<void> {
  if ((await findChangeRequest(requestId))?.status !== 'submitted') return
  const prepared = await platformTransaction(async (tx) => {
    if (!(await awaitsApproval(tx, requestId))) return null
    await requireAllCompared(tx, requestId, by)
    const { unread, doubted } = await unreadOf(tx, requestId)
    const known = await doubtsAboutTheSame(tx, unread.map((entry) => entry.contentSha256))
    const repeated = unread.flatMap((entry) => {
      const before = known.get(entry.contentSha256)
      return before ? [{ entry, before }] : []
    })
    await insertReadings(
      tx,
      requestId,
      by,
      repeated.map(({ entry, before }) => ({ revisionId: entry.revisionId, contentSha256: entry.contentSha256, verdict: 'doubt' as const, doubts: before.doubts, model: before.model, traceId: before.traceId })),
    )
    return { unread, doubted: [...doubted, ...repeated.map(({ entry, before }) => ({ recordId: entry.recordId, doubts: before.doubts }))] }
  })
  if (!prepared) return
  if (prepared.doubted.length > 0) refuseDoubted(prepared.doubted)

  const now = prepared.unread.slice(0, ENTRIES_READ_PER_CALL)
  const organizationId = now.length > 0 ? await getPlatformOrganizationId() : null
  if (now.length > 0 && !organizationId) throw new ApiError(503, 'NOT_READ', 'This deployment names no platform organization, so the second reader cannot be asked.')
  const answers = await Promise.all(now.map((entry) => read(organizationId ?? '', requestId, entry)))
  const readings = answers.flatMap((answer) => ('failure' in answer ? [] : [answer]))
  const failures = answers.flatMap((answer) => ('failure' in answer ? [answer] : []))
  await platformTransaction((tx) => insertReadings(tx, requestId, by, readings))

  const recordOf = new Map(now.map((entry) => [entry.revisionId, entry.recordId]))
  const doubted = readings.filter((reading) => reading.verdict === 'doubt')
  if (doubted.length > 0) refuseDoubted(doubted.map((reading) => ({ recordId: recordOf.get(reading.revisionId)!, doubts: reading.doubts })))
  if (failures.length > 0) {
    throw new ApiError(409, 'NOT_READ', `The second reader gave no answer for ${failures.length} record(s), so nothing was approved.`, {
      problems: failures,
      hint: `Send the same approval once more with a fresh idempotencyKey. If it fails again: ${FOR_A_PERSON}`,
    })
  }
  const left = prepared.unread.length - now.length
  if (left > 0) {
    throw new ApiError(409, 'READING_GOES_ON', `The second reader found no doubt in ${now.length} record(s) now; ${left} are still to be read. Nothing is approved yet.`, {
      hint: `One call reads ${ENTRIES_READ_PER_CALL}. Send the same approval again, with a fresh idempotencyKey, until it answers.`,
    })
  }
}
