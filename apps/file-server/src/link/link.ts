import { Readable } from 'node:stream'
import type { ReadableStream as WebStream } from 'node:stream/web'
import type { FileServer, Transfer } from '../server.ts'
import { isToolErrorCode, ToolError } from '../tools/errors.ts'
import { Problem, type ProblemKind } from '../config/problem.ts'
import type { Log } from './log.ts'
import { type Looked, lookedAt } from './record.ts'
import { LONGEST_WAIT_MS, pause, waitBefore } from './waiting.ts'
import { type Call, LIMITS, type Outcome, PROTOCOL, type ReportedUpdate } from './wire.ts'
import { Refusal, Revoked, type Workspace, writtenOutcome } from './workspace.ts'

const LONGEST_TRAVEL_MS = 3_000
const RESULT_GRACE_MS = 30_000
const FULL_RECHECK_MS = 2_000
const QUICK_MS = 1_000
/** Too large, or no room left: the workspace keeps the reason and tells it itself. */
const NOTED_BY_WORKSPACE = new Set([413, 507])

export interface LinkState {
  state: 'connected' | 'away' | 'revoked'
  problem: { kind: ProblemKind; details: Record<string, string> } | null
}

export interface LinkOptions {
  workspace: Workspace
  server: Pick<FileServer, 'callTool' | 'folders' | 'reading'>
  version: string
  log: Log
  signal: AbortSignal
  update?: () => ReportedUpdate | null
  onState?: (state: LinkState) => void
  onUpdate?: (offer: unknown) => void
  onLooked?: (looked: Looked) => void
}

/** Asks the workspace for calls and answers them, until `signal` aborts or an administrator disconnects this server. */
export async function keepLinked(options: LinkOptions): Promise<'stopped' | 'revoked'> {
  return new Link(options).run()
}

class Link {
  private readonly options: LinkOptions
  private readonly running = new Map<string, Promise<void>>()
  private readonly stoppable = new Map<string, AbortController>()
  private readonly stop = new AbortController()
  private readonly signal: AbortSignal
  private revoked = false
  private failures = 0
  private heard = false

  constructor(options: LinkOptions) {
    this.options = options
    this.signal = AbortSignal.any([options.signal, this.stop.signal])
  }

  async run(): Promise<'stopped' | 'revoked'> {
    while (!this.signal.aborted) {
      try {
        await this.round()
        this.failures = 0
      } catch (error) {
        if (error instanceof Revoked) this.end()
        else if (!this.signal.aborted) await this.stayAway(error)
      }
    }
    await Promise.allSettled(this.running.values())
    if (!this.revoked) return 'stopped'
    this.tell({ state: 'revoked', problem: null })
    this.options.log('link.revoked')
    return 'revoked'
  }

  private async round(): Promise<void> {
    const { workspace, server, version } = this.options
    const free = LIMITS.callsAtOnce - this.running.size
    const asked = Date.now()
    const { calls, abandoned, update } = await workspace.sync(
      {
        protocol: PROTOCOL,
        version,
        waitSeconds: free > 0 && this.heard ? LIMITS.waitSeconds : 0,
        free,
        workingOn: [...this.running.keys()],
        folders: await server.folders(),
        reading: server.reading(),
        update: this.options.update?.() ?? null,
      },
      this.signal,
    )
    this.tell({ state: 'connected', problem: null })
    if (!this.heard) this.options.log('link.connected', { clockAheadMs: workspace.clockAheadMs, tries: this.failures })
    for (const id of abandoned) this.stoppable.get(id)?.abort()
    const nothingNew = calls.length === 0 && abandoned.every((id) => this.running.has(id) && !this.stoppable.has(id))
    for (const call of calls) this.take(call)
    this.options.onUpdate?.(update ?? null)
    const greeting = !this.heard
    this.heard = true
    if (free === 0) await this.untilFree()
    else if (!greeting && nothingNew && Date.now() - asked < QUICK_MS) await pause(QUICK_MS, this.signal)
  }

  private async untilFree(): Promise<void> {
    const waited = new AbortController()
    const patience = pause(FULL_RECHECK_MS, AbortSignal.any([this.signal, waited.signal]))
    await Promise.race([...this.running.values(), patience])
    waited.abort()
  }

  private async stayAway(error: unknown): Promise<void> {
    const refusal = error instanceof Refusal ? error : null
    const problem = asLinkProblem(error)
    const wait = waitBefore(this.failures, refusal && !refusal.passing ? LONGEST_WAIT_MS : refusal?.retryAfterMs)
    this.failures += 1
    this.heard = false
    this.options.log('link.away', { problem: problem.kind, ...problem.details, tries: this.failures, nextTryMs: wait })
    this.tell({ state: 'away', problem })
    await pause(wait, this.signal)
  }

  private end(): void {
    this.revoked = true
    this.stop.abort()
  }

  private tell(state: LinkState): void {
    this.options.onState?.(state)
  }

  private take(call: Call): void {
    if (this.running.has(call.id)) return
    const abandoned = new AbortController()
    if (call.name !== 'save') this.stoppable.set(call.id, abandoned)
    this.running.set(
      call.id,
      this.answer(call, abandoned.signal)
        .catch((error: unknown) => (error instanceof Revoked ? this.end() : this.options.log('call.unanswered', { id: call.id, tool: call.name, ...faultOf(error) })))
        .finally(() => {
          this.running.delete(call.id)
          this.stoppable.delete(call.id)
        }),
    )
  }

  private async answer(call: Call, abandoned: AbortSignal): Promise<void> {
    const started = Date.now()
    const deadline = this.options.workspace.here(call.deadlineAt)
    const outcome = await this.outcomeOf(call, deadline, abandoned)
    const looked = lookedAt(call, outcome)
    if (looked) this.options.onLooked?.(looked)
    if (this.signal.aborted) return
    const written = writtenOutcome(outcome)
    await this.deliver(call.id, written, deadline + RESULT_GRACE_MS)
    this.options.log('call.answered', {
      id: call.id,
      tool: call.name,
      outcome: outcome.outcome === 'failed' ? outcome.error.code : outcome.outcome,
      ms: Date.now() - started,
      bytes: Buffer.byteLength(written),
    })
  }

  private async outcomeOf(call: Call, deadline: number, abandoned: AbortSignal): Promise<Outcome> {
    const left = deadline - Date.now()
    if (left <= 0) return failed('timeout', 'The deadline had passed before the office’s server could begin.')
    const ending = new AbortController()
    const timer = setTimeout(() => ending.abort(new ToolError('timeout', 'The office’s server did not finish before the deadline. Ask for less at once, or ask again.')), Math.min(left, 2 ** 31 - 1))
    const signal = AbortSignal.any([this.signal, ending.signal, abandoned])
    const ended = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    try {
      const result = await Promise.race([
        this.options.server.callTool(call.name, call.arguments, {
          signal,
          deadline: new Date(deadline - Math.min(LONGEST_TRAVEL_MS, left / 10)),
          transfer: this.transferFor(call.id, signal),
        }),
        ended,
      ])
      return { outcome: 'completed', result }
    } catch (error) {
      if (abandoned.aborted || (this.signal.aborted && !ending.signal.aborted)) throw error
      return this.failureFor(call, ending.signal.aborted ? ending.signal.reason : error)
    } finally {
      clearTimeout(timer)
    }
  }

  private failureFor(call: Call, error: unknown): Outcome {
    if (error instanceof Revoked) throw error
    const { code, message } = error as { code?: unknown; message?: unknown }
    if (isToolErrorCode(code)) return failed(code, String(message))
    this.options.log('call.fault', { id: call.id, tool: call.name, ...faultOf(error) })
    return failed('internal', 'The program on the office’s server failed on this. Its log says where.')
  }

  private transferFor(callId: string, signal: AbortSignal): Transfer {
    const { workspace } = this.options
    return {
      upload: (stream, size) =>
        // nosemgrep: javascript.express.security.audit.express-res-sendfile.express-res-sendfile -- not Express: it sends the bytes of a file already found inside a shared folder
        workspace.sendFile(callId, { size, type: 'application/octet-stream', stream: Readable.fromWeb(stream as WebStream<Uint8Array>) }, signal).catch((error: unknown) => {
          if (!(error instanceof Refusal && NOTED_BY_WORKSPACE.has(error.status))) throw error
          this.options.log('file.refused', { id: callId, status: error.status })
        }),
      download: async () => Readable.toWeb(await workspace.fetchFile(callId, signal)) as unknown as ReadableStream<Uint8Array>,
    }
  }

  private async deliver(callId: string, written: string, until: number): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.options.workspace.answer(callId, written, this.signal)
      } catch (error) {
        const wait = waitBefore(attempt)
        const lost = error instanceof Revoked || (error instanceof Refusal && !error.passing) || Date.now() + wait > until || this.signal.aborted
        if (lost) throw error
        await pause(wait, this.signal)
      }
    }
  }
}

const failed = (code: Extract<Outcome, { outcome: 'failed' }>['error']['code'], message: string): Outcome => ({
  outcome: 'failed',
  error: { code, message: message.slice(0, 2_000) },
})

function asLinkProblem(error: unknown): { kind: ProblemKind; details: Record<string, string> } {
  if (error instanceof Problem) return { kind: error.kind, details: error.details }
  if (!(error instanceof Refusal)) return { kind: 'not_workspace', details: {} }
  const details = { status: String(error.status) }
  if (error.status === 426) return { kind: 'outdated', details }
  if (error.status === 407) return { kind: 'proxy', details }
  return { kind: error.passing ? 'workspace_busy' : 'not_workspace', details }
}

/** Where it broke, without the message: that can name a file. */
export function faultOf(error: unknown): { fault: string; at?: string } {
  if (!(error instanceof Error)) return { fault: typeof error }
  const code = (error as NodeJS.ErrnoException).code
  const at = error.stack?.split('\n').find((line) => /^\s+at /.test(line))?.trim().replace(/\(?(?:file:\/\/)?\/?[^()]*[\\/]([^\\/()]+)\)?$/, '($1)')
  return { fault: [error.name, typeof code === 'string' ? code : null].filter(Boolean).join(' '), at }
}
