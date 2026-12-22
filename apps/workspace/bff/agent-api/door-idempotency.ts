import 'server-only'

import { createHash } from 'node:crypto'
import type { AuthorizedSession } from '@/lib/auth/types'
import { CacheUnavailableError, getCachedOrRefuse, incrementCounter, invalidateCached } from '@/lib/cache'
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

const fingerprintOf = (input: OperationInput): string =>
  createHash('sha256')
    .update(JSON.stringify({ params: input.params ?? null, query: input.query ?? null, body: input.body ?? null, ifMatch: input.ifMatch }, sortedFields))
    .digest('hex')

const CLAIM_TTL_MS = 10 * 60 * 1000

const DETERMINISTIC_REFUSALS: ReadonlySet<number> = new Set([400, 404, 422])
export const keptStatus = (status: number): boolean => (status >= 200 && status < 300) || DETERMINISTIC_REFUSALS.has(status)

function refusal(status: number, code: string, detail: string): OperationResult {
  return { status, ok: false, body: { error: detail, code } }
}

async function claimed<T>(claimKey: string, whenFirst: () => Promise<T>, whenTaken: () => Promise<T | null>): Promise<T | null> {
  const place = await incrementCounter(claimKey, 1, CLAIM_TTL_MS)
  if (place === null) throw new CacheUnavailableError(claimKey, 'no claim')
  if (place > 1) return whenTaken()
  try {
    return await whenFirst()
  } finally {
    await invalidateCached(claimKey)
  }
}

export async function oncePerKey(
  op: AgentOperation,
  input: OperationInput,
  session: AuthorizedSession,
  readOnly: boolean,
  run: () => Promise<OperationResult>,
): Promise<OperationResult & { replayed?: true }> {
  const key = input.idempotencyKey
  if (key === undefined || readOnly) return run()
  const merged = variantOfRoute(op.name)?.operation
  const fingerprint = merged ? `${op.name}:${fingerprintOf(input)}` : fingerprintOf(input)
  const cacheKey = `agent-door:idempotency:${session.organizationId}:${session.userId}:${merged ?? op.name}:${key}`
  let ran = false
  let kept: Kept | null
  const keptOr = <T extends Kept | null>(load: () => Promise<T>) =>
    getCachedOrRefuse<Kept | T>(cacheKey, DOOR_IDEMPOTENCY_TTL_MS, load, (value) => value !== null && keptStatus(value.result.status))
  try {
    kept = await keptOr(async () => null)
    kept ??= await claimed(
      `${cacheKey}:running`,
      () =>
        keptOr(async () => {
          ran = true
          return { fingerprint, result: await run() }
        }),
      () => keptOr(async () => null),
    )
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
      `The first call with this ${IDEMPOTENCY_HEADER} is still running, so nothing was run twice. Repeat it with the same key in a moment for its result.`,
    )
  }
  if (kept.fingerprint !== fingerprint) {
    return refusal(422, 'IDEMPOTENCY_KEY_REUSED', `This ${IDEMPOTENCY_HEADER} was used for a different input; use a new key.`)
  }
  return ran ? kept.result : { ...kept.result, replayed: true }
}
