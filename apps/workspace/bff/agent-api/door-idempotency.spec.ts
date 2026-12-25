/**
 * @vitest-environment node
 *
 * `Idempotency-Key` on every door write (ADR-0170): one effect per key and
 * input, the same key with other input refused, a read untouched, a server
 * error not kept, and a cache that cannot be read failing CLOSED.
 */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'


import { type CacheStore, setCacheStore } from '@/lib/cache'
import type { AuthorizedSession } from '@/lib/auth/types'
import { DOOR_IDEMPOTENCY_TTL_MS, NOT_KEPT, oncePerKey } from './door-idempotency'
import type { OperationResult } from './dispatch'
import type { AgentOperation } from './operation'

const op = { name: 'platform-knowledge-change-request-create' } as AgentOperation
const session = { userId: 'user_1', organizationId: 'org_platform' } as AuthorizedSession

function memory(): CacheStore {
  const entries = new Map<string, string>()
  return {
    setIfAbsent: async (key, value) => {
      if (entries.has(key)) return false
      entries.set(key, value)
      return true
    },
    swap: async (key, held, next) => {
      if (entries.get(key) !== held) return false
      if (next === null) entries.delete(key)
      else entries.set(key, next)
      return true
    },
    get: async (key) => entries.get(key) ?? null,
    set: async (key, value) => void entries.set(key, value),
    delete: async (key) => void entries.delete(key),
    deletePrefix: async () => undefined,
  }
}

const created = (id: string): OperationResult => ({ status: 201, ok: true, body: { id } })

afterEach(() => setCacheStore(memory()))

describe('oncePerKey', () => {
  it('runs a keyed write once and answers the repeat with the first result, marked replayed', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created(`cr_${run.mock.calls.length}`))
    const input = { body: { title: 'Wien' }, idempotencyKey: 'k-1' }
    const first = await oncePerKey(op, input, session, false, run)
    const again = await oncePerKey(op, input, session, false, run)
    expect(run).toHaveBeenCalledTimes(1)
    expect(again).toEqual({ ...first, replayed: true })
  })

  it('keeps no secret for the repeat: only the first answer has it', async () => {
    const entries = memory()
    setCacheStore(entries)
    const invite = { name: 'review-guest-invite', shownOnce: ['url'] } as unknown as AgentOperation
    const run = vi.fn(async (): Promise<OperationResult> => ({ status: 201, ok: true, body: { id: 'l_1', url: 'https://x.test/g/token-1' } }))
    const input = { body: {}, idempotencyKey: 'k-1' }

    const first = await oncePerKey(invite, input, session, false, run)
    const again = await oncePerKey(invite, input, session, false, run)

    expect(first.body).toEqual({ id: 'l_1', url: 'https://x.test/g/token-1' })
    expect(again.body).toEqual({ id: 'l_1', url: NOT_KEPT })
  })

  it('refuses the same key with other input (422), and runs nothing', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('cr_1'))
    await oncePerKey(op, { body: { title: 'Wien' }, idempotencyKey: 'k-1' }, session, false, run)
    const reused = await oncePerKey(op, { body: { title: 'Graz' }, idempotencyKey: 'k-1' }, session, false, run)
    expect(reused).toMatchObject({ status: 422, ok: false, body: { code: 'IDEMPOTENCY_KEY_REUSED' } })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('refuses one key reused across the variants or shelves of a merged operation, which the caller sees as one', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('f_1'))
    const create = { name: 'project-folder-create' } as AgentOperation
    const bin = { name: 'project-folder-delete' } as AgentOperation
    const officeCreate = { name: 'office-shelf-folder-create' } as AgentOperation
    const input = { body: { name: 'Pläne' }, idempotencyKey: 'k-f' }
    await oncePerKey(create, input, session, false, run)
    const otherAct = await oncePerKey(bin, input, session, false, run)
    const otherShelf = await oncePerKey(officeCreate, input, session, false, run)
    expect(otherAct).toMatchObject({ status: 422, body: { code: 'IDEMPOTENCY_KEY_REUSED' } })
    expect(otherShelf).toMatchObject({ status: 422, body: { code: 'IDEMPOTENCY_KEY_REUSED' } })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('keys by person: another person’s same key is their own (positive control)', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('cr'))
    await oncePerKey(op, { body: {}, idempotencyKey: 'k' }, session, false, run)
    await oncePerKey(op, { body: {}, idempotencyKey: 'k' }, { ...session, userId: 'user_2' }, false, run)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('runs a keyed write once when the client sends it again before the first has answered', async () => {
    setCacheStore(memory())
    let finish: (result: OperationResult) => void = () => undefined
    const run = vi.fn(() => new Promise<OperationResult>((resolve) => (finish = resolve)))
    const input = { body: { title: 'Wien' }, idempotencyKey: 'k-1' }
    const first = oncePerKey(op, input, session, false, run)
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    const meanwhile = await oncePerKey(op, input, session, false, run)
    expect(meanwhile).toMatchObject({ status: 409, ok: false, body: { code: 'IDEMPOTENCY_IN_PROGRESS' } })
    finish(created('cr_1'))
    await first
    expect(await oncePerKey(op, input, session, false, run)).toMatchObject({ status: 201, replayed: true })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('lets a keyed write run again after the first broke off with an error', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('cr_1')).mockRejectedValueOnce(new Error('route threw'))
    const input = { idempotencyKey: 'k-1' }
    await expect(oncePerKey(op, input, session, false, run)).rejects.toThrow('route threw')
    expect(await oncePerKey(op, input, session, false, run)).toMatchObject({ status: 201 })
  })

  it('takes the same input with its fields in another order as the same input', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('cr_1'))
    await oncePerKey(op, { body: { title: 'Wien', at: { x: 1, y: 2 } }, idempotencyKey: 'k-1' }, session, false, run)
    const again = await oncePerKey(op, { body: { at: { y: 2, x: 1 }, title: 'Wien' }, idempotencyKey: 'k-1' }, session, false, run)
    expect(again).toMatchObject({ status: 201, replayed: true })
  })

  it('takes another version to save against as other input', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('cr_1'))
    await oncePerKey(op, { body: {}, ifMatch: '"1"', idempotencyKey: 'k-1' }, session, false, run)
    expect(await oncePerKey(op, { body: {}, ifMatch: '"2"', idempotencyKey: 'k-1' }, session, false, run)).toMatchObject({ status: 422 })
  })

  it('keeps no refusal that depends on the moment: a missing yes, a conflict, a rate limit', async () => {
    setCacheStore(memory())
    for (const status of [403, 409, 412, 429]) {
      const run = vi.fn(async () => ({ status, ok: false, body: {} }))
      await oncePerKey(op, { idempotencyKey: `k${status}` }, session, false, run)
      await oncePerKey(op, { idempotencyKey: `k${status}` }, session, false, run)
      expect(run, String(status)).toHaveBeenCalledTimes(2)
    }
    const invalid = vi.fn(async () => ({ status: 422, ok: false, body: {} }))
    await oncePerKey(op, { idempotencyKey: 'k422' }, session, false, invalid)
    await oncePerKey(op, { idempotencyKey: 'k422' }, session, false, invalid)
    expect(invalid).toHaveBeenCalledTimes(1)
  })

  it('does not run a write again when its result could not be stored', async () => {
    const store = memory()
    const claims: number[] = []
    const setIfAbsent = async (key: string, value: string, ttlMs: number) => {
      claims.push(ttlMs)
      return (await store.setIfAbsent?.(key, value, ttlMs)) ?? false
    }
    setCacheStore({ ...store, setIfAbsent, set: async () => { throw new Error('cache full') } })
    const run = vi.fn(async () => created('cr_1'))
    const input = { body: { title: 'Wien' }, idempotencyKey: 'k-1' }
    expect(await oncePerKey(op, input, session, false, run)).toEqual(created('cr_1'))
    expect(claims).toEqual([DOOR_IDEMPOTENCY_TTL_MS])
    expect(await oncePerKey(op, input, session, false, run)).toMatchObject({ status: 409, body: { code: 'IDEMPOTENCY_IN_PROGRESS' } })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('still refuses the write hours later when its result was never kept', async () => {
    vi.useFakeTimers()
    try {
      const claims = new Map<string, number>()
      const store = memory()
      const setIfAbsent = async (key: string, _owner: string, ttlMs: number) => {
        if ((claims.get(key) ?? 0) > Date.now()) return false
        claims.set(key, Date.now() + ttlMs)
        return true
      }
      setCacheStore({ ...store, setIfAbsent, set: async () => Promise.reject(new Error('cache full')) })
      const run = vi.fn(async () => created('cr_1'))
      await oncePerKey(op, { idempotencyKey: 'k-1' }, session, false, run)
      vi.advanceTimersByTime(DOOR_IDEMPOTENCY_TTL_MS - 60_000)
      expect(await oncePerKey(op, { idempotencyKey: 'k-1' }, session, false, run)).toMatchObject({ status: 409 })
      expect(run).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('runs the write when its claim was made but the answer to the claim was lost', async () => {
    const store = memory()
    const setIfAbsent = async (key: string, value: string, ttlMs: number) => {
      await store.setIfAbsent?.(key, value, ttlMs)
      throw new Error('Command timed out')
    }
    setCacheStore({ ...store, setIfAbsent })
    const run = vi.fn(async () => created('cr_1'))
    expect(await oncePerKey(op, { body: {}, idempotencyKey: 'k-1' }, session, false, run)).toEqual(created('cr_1'))
    expect(await oncePerKey(op, { body: {}, idempotencyKey: 'k-1' }, session, false, run)).toMatchObject({ status: 201, replayed: true })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('frees the key after a server error although the first release failed', async () => {
    const store = memory()
    let failing = true
    setCacheStore({
      ...store,
      swap: async (...args) => {
        if (failing) {
          failing = false
          throw new Error('Command timed out')
        }
        return (await store.swap?.(...args)) ?? false
      },
    })
    const run = vi.fn(async (): Promise<OperationResult> => ({ status: 503, ok: false, body: {} }))
    await oncePerKey(op, { idempotencyKey: 'k' }, session, false, run)
    await oncePerKey(op, { idempotencyKey: 'k' }, session, false, run)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('does not free a claim another call made after its own release went through unanswered', async () => {
    const store = memory()
    let claimed = ''
    let taken = false
    setCacheStore({
      ...store,
      setIfAbsent: async (key, value, ttlMs) => {
        claimed = key
        return (await store.setIfAbsent?.(key, value, ttlMs)) ?? false
      },
      swap: async (...args) => {
        const swapped = (await store.swap?.(...args)) ?? false
        if (taken) return swapped
        taken = true
        await store.set(claimed, 'another call', DOOR_IDEMPOTENCY_TTL_MS)
        throw new Error('Command timed out')
      },
    })
    await oncePerKey(op, { idempotencyKey: 'k' }, session, false, async () => ({ status: 503, ok: false, body: {} }))
    expect(await store.get(claimed)).toBe('another call')
  })

  it('keeps a write, and proposals of two conversations, under one key apart', async () => {
    setCacheStore(memory())
    const input = (title: string) => ({ body: { title }, idempotencyKey: 'k-1' })
    await oncePerKey(op, input('Wien'), session, false, async () => created('proposal_1'), 'chat_1')
    expect(await oncePerKey(op, input('Graz'), session, false, async () => created('cr_1'))).toEqual(created('cr_1'))
    expect(await oncePerKey(op, input('Wien'), session, false, async () => created('proposal_2'), 'chat_1')).toMatchObject({ replayed: true, body: { id: 'proposal_1' } })
    expect(await oncePerKey(op, input('Wien'), session, false, async () => created('proposal_3'), 'chat_2')).toEqual(created('proposal_3'))
  })

  it('takes a repeat that would wait longer for the answer as the same input', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('ask_1'))
    await oncePerKey(op, { body: { question: 'Traufe?', waitSeconds: 0 }, idempotencyKey: 'k-1' }, session, false, run)
    const again = await oncePerKey(op, { body: { question: 'Traufe?' }, idempotencyKey: 'k-1' }, session, false, run)
    expect(again).toMatchObject({ status: 201, replayed: true })
  })

  it('keeps the results of two keys apart when one is the other with a suffix', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => created('cr_1'))
    const call = (idempotencyKey: string) => oncePerKey(op, { body: {}, idempotencyKey }, session, false, run)
    await call('k:running')
    await call('k')
    expect(await call('k:running')).toMatchObject({ replayed: true })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('still knows a result kept before the fields were sorted', async () => {
    const store = memory()
    setCacheStore(store)
    const input = { params: { id: 'p' }, body: { title: 'Wien' }, idempotencyKey: 'k-1' }
    const fingerprint = createHash('sha256').update(JSON.stringify({ params: input.params, query: null, body: input.body })).digest('hex')
    await store.set(`agent-door:idempotency:org_platform:user_1:${op.name}:k-1`, JSON.stringify({ fingerprint, result: created('cr_1') }), 1)
    const run = vi.fn(async () => created('cr_2'))
    expect(await oncePerKey(op, input, session, false, run)).toEqual({ ...created('cr_1'), replayed: true })
    expect(run).not.toHaveBeenCalled()
  })

  it('runs a read and a call without a key every time, and does not keep a server error', async () => {
    setCacheStore(memory())
    const run = vi.fn(async () => ({ status: 503, ok: false, body: {} }))
    await oncePerKey(op, { idempotencyKey: 'k' }, session, true, run)
    await oncePerKey(op, {}, session, false, run)
    await oncePerKey(op, { idempotencyKey: 'k5' }, session, false, run)
    await oncePerKey(op, { idempotencyKey: 'k5' }, session, false, run)
    expect(run).toHaveBeenCalledTimes(4)
  })

  it('fails closed when the cache cannot be read: a keyed write is not run (503)', async () => {
    setCacheStore({ ...memory(), get: async () => Promise.reject(new Error('dragonfly down')) })
    const run = vi.fn(async () => created('cr'))
    const answer = await oncePerKey(op, { idempotencyKey: 'k' }, session, false, run)
    expect(answer).toMatchObject({ status: 503, body: { code: 'IDEMPOTENCY_UNAVAILABLE' } })
    expect(run).not.toHaveBeenCalled()
  })

  it('keeps what an outside service answered to the chat that asked, and does not send a call again whose end is unknown', async () => {
    setCacheStore(memory())
    const call = { name: 'connector-call', outsideAnswer: () => null } as unknown as AgentOperation
    const input = { body: { tool: 'send' }, idempotencyKey: 'k-1' }
    const run = vi.fn(async (): Promise<OperationResult> => ({ status: 502, ok: false, body: { error: 'no answer' } }))
    await oncePerKey(call, input, session, false, run, 'chat:a')
    expect(await oncePerKey(call, input, session, false, run, 'chat:a')).toMatchObject({ status: 502, replayed: true })
    expect(run).toHaveBeenCalledTimes(1)
    expect(await oncePerKey(call, input, session, false, run, 'chat:b')).not.toHaveProperty('replayed')
    expect(run).toHaveBeenCalledTimes(2)
  })
})
