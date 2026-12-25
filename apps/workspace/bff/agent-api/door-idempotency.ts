import 'server-only'

import { createHash, randomUUID } from 'node:crypto'
import type { AuthorizedSession } from '@/lib/auth/types'
import { CacheUnavailableError, claimOrRefuse, getCachedOrRefuse, releaseClaim, setCachedOrRefuse } from '@/lib/cache'
import type { OperationInput, OperationResult } from './dispatch'
import type { AgentOperation } from './operation'
import { variantOfRoute } from './catalog/merged-routes'
import { isRecord } from './json-record'

export const IDEMPOTENCY_HEADER = 'Idempotency-Key'

export const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{1,255}$/

export const DOOR_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000

export const IDEMPOTENCY_KEY_DESCRIPTION =
  'Every write takes a top-level `idempotencyKey` (sent as Idempotency-Key): a fresh value (a UUID) per intended ' +
  'write. Repeating the call with the same key and input answers the first result and changes nothing; the same key ' +
  'with other input is refused (422).'

export const IDEMPOTENCY_KEY_SCHEMA = { type: 'string' } as const

interface Kept {
  fingerprint: string
  result: OperationResult
}

const sortedFields = (_: string, value: unknown): unknown =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value

const digestOf = (value: unknown, replacer?: typeof sortedFields): string =>
  createHash('sha256').update(JSON.stringify(value, replacer)).digest('hex')

function withoutWait(body: unknown): unknown {
  if (!isRecord(body) || !('waitSeconds' in body)) return body
  const { waitSeconds: _howLong, ...asked } = body
  return asked
}

function fingerprintsOf(input: OperationInput, prefix: string): { current: string; known: ReadonlySet<string> } {
  const { params = null, query = null, body = null, ifMatch } = input
  const digest = (asked: unknown) => prefix + digestOf({ params, query, body: asked, ifMatch }, sortedFields)
  const current = digest(withoutWait(body))
  const unsorted = ifMatch === undefined ? [prefix + digestOf({ params, query, body })] : []
  return { current, known: new Set([current, digest(body), ...unsorted]) }
}

const KEEP_ATTEMPTS = 3

export const NOT_KEPT = 'Shown only in the first answer to this call.'

function keepable(kept: Kept, shownOnce: readonly string[] = []): Kept {
  const { body } = kept.result
  if (shownOnce.length === 0 || !isRecord(body)) return kept
  const masked = Object.fromEntries(Object.entries(body).map(([name, value]) => [name, shownOnce.includes(name) ? NOT_KEPT : value]))
  return { ...kept, result: { ...kept.result, body: masked } }
}

const DETERMINISTIC_REFUSALS: ReadonlySet<number> = new Set([400, 404, 422])
export const keptStatus = (status: number, mayHaveRun = false): boolean =>
  (status >= 200 && status < 300) || DETERMINISTIC_REFUSALS.has(status) || (mayHaveRun && status >= 500)

function refusal(status: number, code: string, detail: string): OperationResult {
  return { status, ok: false, body: { error: detail, code } }
}

async function keepResult(cacheKey: string, kept: Kept): Promise<boolean> {
  for (let attempt = 1; attempt <= KEEP_ATTEMPTS; attempt += 1) {
    try {
      await setCachedOrRefuse(cacheKey, kept, DOOR_IDEMPOTENCY_TTL_MS)
      return true
    } catch (error) {
      console.error('[mcp] a keyed write ran and its result was not kept', attempt, error)
    }
  }
  return false
}

const readKept = (cacheKey: string) => getCachedOrRefuse<Kept | null>(cacheKey, DOOR_IDEMPOTENCY_TTL_MS, async () => null, () => false)

async function runClaimed(
  cacheKey: string,
  claimKey: string,
  op: AgentOperation,
  run: () => Promise<Kept>,
): Promise<{ kept: Kept | null; ran: boolean }> {
  const owner = randomUUID()
  if (!(await claimOrRefuse(claimKey, owner, DOOR_IDEMPOTENCY_TTL_MS))) return { kept: await readKept(cacheKey), ran: false }
  let release = true
  try {
    const earlier = await readKept(cacheKey)
    if (earlier) return { kept: earlier, ran: false }
    const kept = await run()
    if (keptStatus(kept.result.status, op.outsideAnswer !== undefined)) release = await keepResult(cacheKey, keepable(kept, op.shownOnce))
    return { kept, ran: true }
  } finally {
    for (let attempt = 1; release && attempt <= KEEP_ATTEMPTS; attempt += 1) release = !(await releaseClaim(claimKey, owner))
  }
}

export async function oncePerKey(
  op: AgentOperation,
  input: OperationInput,
  session: AuthorizedSession,
  readOnly: boolean,
  run: () => Promise<OperationResult>,
  within?: string,
): Promise<OperationResult & { replayed?: true }> {
  const key = input.idempotencyKey
  if (key === undefined || readOnly) return run()
  const merged = variantOfRoute(op.name)?.operation
  const { current: fingerprint, known } = fingerprintsOf(input, merged ? `${op.name}:` : '')
  const caller = `${session.organizationId}:${session.userId}:${merged ?? op.name}:${key}`
  const space = within === undefined ? 'agent-door' : `agent-door:${within}`
  const cacheKey = `${space}:idempotency:${caller}`
  let ran = false
  let kept: Kept | null
  try {
    kept = await readKept(cacheKey)
    if (!kept) {
      const first = await runClaimed(cacheKey, `${space}:idempotency-claim:${caller}`, op, async () => ({
        fingerprint,
        result: await run(),
      }))
      kept = first.kept
      ran = first.ran
    }
  } catch (error) {
    if (!(error instanceof CacheUnavailableError)) throw error
    console.warn(`[mcp] ${op.name}: idempotency store unavailable; the keyed call was not run`)
    return refusal(
      503,
      'IDEMPOTENCY_UNAVAILABLE',
      `${IDEMPOTENCY_HEADER} cannot be honoured right now, so nothing was run. Retry later with the same key.`,
    )
  }
  if (!kept) {
    return refusal(
      409,
      'IDEMPOTENCY_IN_PROGRESS',
      `The first call with this ${IDEMPOTENCY_HEADER} is still running, or ended without a result to repeat. Nothing was run twice. Repeat it with the same key in a moment; if this answer stays, read whether the change was made before you use a new key.`,
    )
  }
  if (!known.has(kept.fingerprint)) {
    return refusal(422, 'IDEMPOTENCY_KEY_REUSED', `This ${IDEMPOTENCY_HEADER} was used for a different input; use a new key.`)
  }
  return ran ? kept.result : { ...kept.result, replayed: true }
}
