import type { Readable } from 'node:stream'
import type { ZodType } from 'zod'
import { Problem } from '../config/problem.ts'
import { type Answer, type Ask, type Network, type Outgoing, readJson } from './network.ts'
import { connectResponseSchema, LIMITS, NOT_CONNECTED, officeResponseSchema, type Outcome, PROTOCOL, type Platform, type SyncRequest, type SyncResponse, syncResponseSchema } from './wire.ts'

const ORDINARY_SILENCE_MS = 30_000
const FILE_SILENCE_MS = 60_000
const PATHS = { connection: '/api/file-server/connection', sync: '/api/file-server/sync', calls: '/api/file-server/calls' }

/** The Date header counts whole seconds and travels a while: less than this says nothing. */
const SMALLEST_CLOCK_DIFFERENCE_MS = 2_000

export class Revoked extends Error {}

export class Refusal extends Error {
  readonly status: number
  readonly retryAfterMs: number | null

  constructor(status: number, retryAfterMs: number | null = null) {
    super(`The workspace answered ${status}.`)
    this.status = status
    this.retryAfterMs = retryAfterMs
  }

  /** A 401 without the workspace's own word is somebody in between, or a workspace of another version. */
  get passing(): boolean {
    return this.status >= 500 || this.status === 401 || this.status === 408 || this.status === 425 || this.status === 429
  }
}

export interface Introduction {
  code: string
  machine: string
  name: string
  platform: Platform
  version: string
  folders: { name: string; saves: boolean }[]
}

function retryAfter(answer: Answer): number | null {
  const seconds = Number(answer.headers['retry-after'])
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
}

async function refuse(answer: Answer): Promise<never> {
  if (answer.status === 401) {
    const spoken = (await readJson(answer).catch(() => null)) as { code?: unknown } | null
    if (spoken?.code === NOT_CONNECTED) throw new Revoked()
  } else answer.body.resume()
  throw new Refusal(answer.status, retryAfter(answer))
}

export const introduce = (network: Network, workspace: string, introduction: Introduction): Promise<{ token: string; organizationName: string | null }> =>
  withCode(network, workspace, connectResponseSchema, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ protocol: PROTOCOL, ...introduction }) })

export const askWhose = (network: Network, workspace: string, code: string): Promise<{ organizationName: string }> =>
  withCode(network, workspace, officeResponseSchema, { method: 'GET', headers: { authorization: `Bearer ${code}` } })

async function withCode<Accepted>(network: Network, workspace: string, schema: ZodType<Accepted>, { headers, ...asking }: Omit<Ask, 'silentMs'>): Promise<Accepted> {
  const answer = await network.ask(workspace + PATHS.connection, { ...asking, headers: { ...headers, accept: 'application/json' }, silentMs: ORDINARY_SILENCE_MS })
  const details = { host: new URL(workspace).host, status: String(answer.status) }
  const spoken = await readJson(answer).catch(() => undefined)
  if (answer.status >= 200 && answer.status < 300) {
    const accepted = schema.safeParse(spoken)
    if (accepted.success) return accepted.data
    throw new Problem('not_workspace', details)
  }
  if (answer.status === 407) throw new Problem('proxy', details)
  if (answer.status === 429) throw new Problem('code_tries', details)
  if (answer.status >= 500) throw new Problem('workspace_busy', details)
  if (spoken === undefined || spoken === null || answer.status < 400) throw new Problem('not_workspace', details)
  if (answer.status === 426 || errorCode(spoken) === 'protocol') throw new Problem('outdated', details)
  throw new Problem('code', details)
}

function errorCode(spoken: unknown): string | null {
  const error = (spoken as { error?: unknown; code?: unknown } | null)?.error
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : (spoken as { code?: unknown }).code
  return typeof code === 'string' ? code.toLowerCase() : null
}

export class Workspace {
  /** How far the workspace's clock is ahead of this computer's. */
  clockAheadMs = 0
  private readonly network: Network
  private readonly origin: string
  private readonly token: string

  constructor(network: Network, origin: string, token: string) {
    this.network = network
    this.origin = origin
    this.token = token
  }

  here(moment: string): number {
    return Date.parse(moment) - this.clockAheadMs
  }

  async sync(request: SyncRequest, signal: AbortSignal): Promise<SyncResponse> {
    const answer = await this.ask('POST', PATHS.sync, { json: request, silentMs: request.waitSeconds * 1000 + ORDINARY_SILENCE_MS, signal })
    if (answer.status !== 200) return refuse(answer)
    this.readClock(answer)
    return syncResponseSchema.parse(await readJson(answer))
  }

  async answer(callId: string, outcome: string, signal: AbortSignal): Promise<void> {
    const answer = await this.ask('POST', `${PATHS.calls}/${callId}/result`, { json: outcome, silentMs: FILE_SILENCE_MS, signal })
    if (answer.status >= 300) return refuse(answer)
    answer.body.resume()
  }

  async sendFile(callId: string, file: Outgoing, signal: AbortSignal): Promise<void> {
    const answer = await this.ask('PUT', `${PATHS.calls}/${callId}/file`, { file, silentMs: FILE_SILENCE_MS, signal })
    if (answer.status >= 300) return refuse(answer)
    answer.body.resume()
  }

  async fetchFile(callId: string, signal: AbortSignal): Promise<Readable> {
    const answer = await this.ask('GET', `${PATHS.calls}/${callId}/file`, { silentMs: FILE_SILENCE_MS, signal })
    if (answer.status !== 200) return refuse(answer)
    return answer.body
  }

  async leave(): Promise<void> {
    const answer = await this.ask('DELETE', PATHS.connection, { silentMs: ORDINARY_SILENCE_MS })
    if (answer.status >= 300 && answer.status !== 404) return refuse(answer)
    answer.body.resume()
  }

  private ask(method: string, path: string, { json, file, silentMs, signal }: { json?: object | string; file?: Outgoing; silentMs: number; signal?: AbortSignal }): Promise<Answer> {
    const body = json === undefined ? file : typeof json === 'string' ? json : JSON.stringify(json)
    return this.network.ask(this.origin + path, {
      method,
      headers: { authorization: `Bearer ${this.token}`, accept: 'application/json', ...(json === undefined ? {} : { 'content-type': 'application/json' }) },
      body,
      silentMs,
      signal,
    })
  }

  private readClock(answer: Answer): void {
    const told = Date.parse(answer.headers.date ?? '')
    const ahead = told - Date.now()
    if (Number.isFinite(ahead)) this.clockAheadMs = Math.abs(ahead) < SMALLEST_CLOCK_DIFFERENCE_MS ? 0 : ahead
  }
}

export function writtenOutcome(outcome: Outcome): string {
  const written = JSON.stringify(outcome)
  if (Buffer.byteLength(written) <= LIMITS.resultBytes) return written
  const failure: Outcome = {
    outcome: 'failed',
    error: { code: 'invalid', message: 'The answer is larger than 8 MB. Ask for less at once: fewer paths, a lower max_characters or limit, or a narrower folder.' },
  }
  return JSON.stringify(failure)
}
