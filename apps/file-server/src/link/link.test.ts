import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FakeWorkspace, type FakeWorkspaceOptions } from '../../tests/fake-workspace.ts'
import type { CallOptions } from '../server.ts'
import { ToolError } from '../tools/errors.ts'
import { keepLinked, type LinkState } from './link.ts'
import type { Log, LogValue } from './log.ts'
import { Network } from './network.ts'
import { Workspace } from './workspace.ts'

type Tool = (args: Record<string, unknown>, options: CallOptions) => Promise<Record<string, unknown>>

const ending: (() => Promise<unknown>)[] = []
afterEach(async () => {
  await Promise.all(ending.splice(0).map((end) => end()))
})

async function linked(tools: Record<string, Tool>, options: FakeWorkspaceOptions = {}) {
  const fake = await new FakeWorkspace(options).start()
  fake.connected = true
  const network = new Network(null)
  const stop = new AbortController()
  const states: LinkState[] = []
  const lines: { event: string; details?: Record<string, LogValue> }[] = []
  const log: Log = (event, details) => void lines.push({ event, details })
  const ended = keepLinked({
    workspace: new Workspace(network, fake.url, fake.token),
    server: {
      callTool: async (name, args, callOptions = {}) => tools[name]!(args as Record<string, unknown>, callOptions),
      folders: async () => [{ name: 'Projekte', saves: true, problem: null }],
      reading: () => null,
    },
    version: '0.1.0',
    log,
    signal: stop.signal,
    onState: (state) => states.push(state),
  })
  ending.push(async () => {
    stop.abort()
    await ended
    network.close()
    await fake.stop()
  })
  return { fake, states, lines, ended, stop }
}

const completed = (result: Record<string, unknown>) => ({ outcome: 'completed', result })
const failure = (code: string) => ({ outcome: 'failed', error: { code, message: expect.any(String) } })

describe('answering', () => {
  test('a call comes back as the tool answered it', async () => {
    const { fake } = await linked({ list: async ({ folder }) => ({ entries: [], total: 0, complete: true, folder }) })
    await expect(fake.ask('list', { folder: 'Projekte' }).answer).resolves.toEqual(completed({ entries: [], total: 0, complete: true, folder: 'Projekte' }))
  })

  test('eight calls run side by side, the ninth waits for a free slot', async () => {
    let running = 0
    let most = 0
    const slow: Tool = async () => {
      most = Math.max(most, (running += 1))
      await sleep(300)
      running -= 1
      return {}
    }
    const { fake } = await linked({ read: slow })
    const started = Date.now()
    await Promise.all(Array.from({ length: 16 }, () => fake.ask('read', {}).answer))
    expect(most).toBe(8)
    expect(Date.now() - started).toBeLessThan(3_000)
    expect(Math.max(...fake.syncs.map(({ workingOn }) => workingOn.length))).toBe(8)
    expect(fake.syncs.every(({ free, workingOn }) => free + workingOn.length === 8)).toBe(true)
  })

  test('a slow call does not hold up a quick one', async () => {
    const { fake } = await linked({ grep: () => sleep(2_000, {}), list: async () => ({}) })
    const slow = fake.ask('grep', {})
    await sleep(100)
    const started = Date.now()
    await fake.ask('list', {}).answer
    expect(Date.now() - started).toBeLessThan(1_000)
    await slow.answer
  })

  test('a fault of the tool keeps its code, anything else is internal and says nothing about the file', async () => {
    const { fake, lines } = await linked({
      list: async () => {
        throw new ToolError('not_found', 'There is no folder “Statik”.')
      },
      read: async () => {
        throw new Error("EIO: '/srv/Projekte/Kündigung Huber.pdf'")
      },
    })
    await expect(fake.ask('list', {}).answer).resolves.toEqual({ outcome: 'failed', error: { code: 'not_found', message: 'There is no folder “Statik”.' } })
    await expect(fake.ask('read', {}).answer).resolves.toEqual(failure('internal'))
    expect(lines.some(({ event }) => event === 'call.fault')).toBe(true)
    expect(JSON.stringify(lines)).not.toContain('Huber')
  })

  test('the deadline ends a call that never comes back', async () => {
    let told: AbortSignal | undefined
    const { fake } = await linked({
      grep: (_, { signal }) => {
        told = signal
        return new Promise(() => {})
      },
    })
    await expect(fake.ask('grep', {}, { seconds: 1 }).answer).resolves.toEqual(failure('timeout'))
    expect(told?.aborted).toBe(true)
  })

  test('what nobody waits for any more is stopped, and its places are free again', async () => {
    const told: AbortSignal[] = []
    const { fake, lines } = await linked({
      send: (_, { signal }) => {
        told.push(signal!)
        return new Promise(() => {})
      },
      list: async () => ({}),
    })
    const hashes = Array.from({ length: 8 }, () => fake.ask('send', { fingerprint: true }))
    await vi.waitFor(() => expect(told).toHaveLength(8))
    for (const { id } of hashes) fake.abandon(id)
    const asked = Date.now()
    await expect(fake.ask('list', {}).answer).resolves.toEqual(completed({}))
    expect(Date.now() - asked).toBeLessThan(3_000)
    expect(told.every(({ aborted }) => aborted)).toBe(true)
    expect(fake.answers).toHaveLength(1)
    expect(lines.filter(({ event }) => event === 'call.fault')).toEqual([])
  })

  test('a file being saved is saved to its end, whoever left', async () => {
    let saved = false
    const { fake } = await linked({
      save: async (_, { signal }) => {
        await sleep(1_500)
        signal!.throwIfAborted()
        saved = true
        return {}
      },
    })
    const { id } = fake.ask('save', {})
    await vi.waitFor(() => expect(fake.syncs.some(({ workingOn }) => workingOn.includes(id))).toBe(true))
    fake.abandon(id)
    await vi.waitFor(() => expect(saved).toBe(true), 3_000)
    expect(fake.syncs.length).toBeLessThan(8)
  })

  test('the tool gets its deadline in this computer’s time and with room for the way back', async () => {
    let given: Date | undefined
    const { fake } = await linked(
      {
        grep: async (_, { deadline }) => {
          given = deadline
          return {}
        },
      },
      { clockAheadMs: 3_600_000 },
    )
    const asked = Date.now()
    await expect(fake.ask('grep', {}, { seconds: 30 }).answer).resolves.toEqual(completed({}))
    expect(given!.getTime() - asked).toBeGreaterThan(24_000)
    expect(given!.getTime() - asked).toBeLessThan(29_500)
  })

  test('an answer over the limit says what to ask for instead', async () => {
    const { fake } = await linked({ read: async () => ({ text: 'x'.repeat(8_100_000) }) })
    await expect(fake.ask('read', {}).answer).resolves.toEqual(failure('invalid'))
  })
})

describe('files', () => {
  const inParts = (file: Buffer): ReadableStream<Uint8Array> => {
    let at = 0
    return new ReadableStream({
      pull(controller) {
        if (at >= file.byteLength) return controller.close()
        controller.enqueue(new Uint8Array(file.subarray(at, (at += 65_536))))
      },
    })
  }

  test('a big file arrives whole', async () => {
    const file = randomBytes(60_000_000)
    const { fake } = await linked({
      send: async (_, { transfer }) => {
        await transfer!.upload(inParts(file), file.byteLength)
        return {}
      },
    })
    const { id, answer } = fake.ask('send', {})
    await expect(answer).resolves.toEqual(completed({}))
    expect(fake.sha256(id)).toBe(createHash('sha256').update(file).digest('hex'))
  })

  test.each([
    ['shorter', 999],
    ['longer', 1_001],
  ])('a file that turned out %s than announced is not taken', async (_, real) => {
    let fault: unknown
    const { fake } = await linked({
      send: async (_, { transfer }) => {
        await transfer!.upload(inParts(randomBytes(real)), 1_000).catch((error: unknown) => (fault = error))
        return {}
      },
    })
    await fake.ask('send', {}).answer
    expect(String(fault)).toContain('changed while it was read')
    expect(fake.received.size).toBe(0)
  })

  test('a file that breaks off while it is read is not taken', async () => {
    let fault: unknown
    const { fake } = await linked({
      send: async (_, { transfer }) => {
        const broken = new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.error(new Error('changed'))
          },
        })
        await transfer!.upload(broken, 1_000).catch((error: unknown) => (fault = error))
        return {}
      },
    })
    await expect(fake.ask('send', {}).answer).resolves.toEqual(completed({}))
    expect(String(fault)).toContain('broke off')
    expect(fake.received.size).toBe(0)
  })

  test('a file the workspace refuses is not sent to its end', async () => {
    let read = 0
    const { fake } = await linked({
      send: async (_, { transfer }) => {
        const endless = new ReadableStream<Uint8Array>({
          pull(controller) {
            read += 65_536
            controller.enqueue(new Uint8Array(65_536))
          },
        })
        await transfer!.upload(endless, 2_000_000_000)
        return {}
      },
    })
    fake.largestFile = 1_000_000
    await expect(fake.ask('send', {}).answer).resolves.toEqual(completed({}))
    expect(fake.received.size).toBe(0)
    expect(read).toBeLessThan(100_000_000)
  })

  test('a file to save comes from the workspace', async () => {
    const file = randomBytes(3_000_000)
    const { fake } = await linked({
      save: async ({ key }, { transfer }) => {
        const parts: Uint8Array[] = []
        for await (const part of await transfer!.download()) parts.push(part)
        return { key, same: Buffer.concat(parts).equals(file) }
      },
    })
    const { id, answer } = fake.ask('save', {})
    fake.offered.set(id, file)
    await expect(answer).resolves.toEqual(completed({ same: true }))
  })
})

describe('when the line breaks', () => {
  test('it comes back by itself and says that it was away', async () => {
    const { fake, states } = await linked({ list: async () => ({}) })
    await vi.waitFor(() => expect(states.at(-1)?.state).toBe('connected'))
    await fake.stop()
    await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ state: 'away', problem: { kind: 'unreachable' } }))
    await fake.start()
    await vi.waitFor(() => expect(states.at(-1)?.state).toBe('connected'), 10_000)
    await expect(fake.ask('list', {}).answer).resolves.toEqual(completed({}))
  })

  test('an answer that was ready during the break is delivered afterwards', async () => {
    const { fake } = await linked({ list: () => sleep(500, { late: true }) })
    const { answer } = fake.ask('list', {})
    await vi.waitFor(() => expect(fake.syncs.some(({ workingOn }) => workingOn.length === 1)).toBe(true))
    await fake.stop()
    await sleep(700)
    await fake.start()
    await expect(answer).resolves.toEqual(completed({ late: true }))
  })

  test('a workspace that is being updated is asked again after the time it names', async () => {
    const { fake, states, lines } = await linked({ list: async () => ({}) })
    await vi.waitFor(() => expect(states.at(-1)?.state).toBe('connected'))
    fake.failWith = { status: 503, headers: { 'retry-after': '2' } }
    fake.cutLines()
    await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ state: 'away', problem: { kind: 'workspace_busy' } }), 5_000)
    expect(lines.filter(({ event }) => event === 'link.away').at(-1)?.details?.nextTryMs).toBeGreaterThanOrEqual(2_000)
    fake.failWith = null
    await vi.waitFor(() => expect(states.at(-1)?.state).toBe('connected'), 10_000)
  })

  test('a page in between that answers everything with OK is not the workspace', async () => {
    const { fake, states } = await linked({})
    fake.failWith = { status: 200, headers: { 'content-type': 'text/html' }, body: '<h1>Guest network</h1>' }
    fake.cutLines()
    await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ state: 'away', problem: { kind: 'not_workspace' } }), 5_000)
    fake.failWith = null
  })

  test.each([
    ['a gateway', { status: 401, headers: { 'content-type': 'text/plain' }, body: 'Unauthorized' }],
    ['a workspace that does not have this yet', { status: 401, body: '{"code":"UNAUTHORIZED"}' }],
  ])('a 401 of %s ends nothing, and what was being worked on still arrives', async (_, refusal) => {
    const { fake, states } = await linked({ list: () => sleep(1_000, { late: true }) })
    const { answer } = fake.ask('list', {})
    await vi.waitFor(() => expect(fake.syncs.some(({ workingOn }) => workingOn.length === 1)).toBe(true))
    fake.failWith = refusal
    fake.cutLines()
    await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ state: 'away', problem: { kind: 'workspace_busy' } }), 5_000)
    await sleep(1_500)
    fake.failWith = null
    await expect(answer).resolves.toEqual(completed({ late: true }))
    await vi.waitFor(() => expect(states.at(-1)?.state).toBe('connected'), 10_000)
    expect(states.map(({ state }) => state)).not.toContain('revoked')
  })

  test('a server that was disconnected stops and says so', async () => {
    const { fake, states, ended } = await linked({})
    await vi.waitFor(() => expect(states.at(-1)?.state).toBe('connected'))
    fake.revoke()
    await expect(ended).resolves.toBe('revoked')
    expect(states.at(-1)?.state).toBe('revoked')
    const before = fake.syncs.length
    await sleep(1_500)
    expect(fake.syncs.length).toBe(before)
  })
})
