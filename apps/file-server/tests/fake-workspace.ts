import { createHash, randomBytes, randomUUID } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import https from 'node:https'
import type { AddressInfo, Socket } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { type Call, connectRequestSchema, type Outcome, outcomeSchema, type SyncRequest, syncRequestSchema } from '../src/link/wire.ts'

export const GOOD_CODE = '7K3QD-M9XTB-4RWHZ-P2VCE'

interface Question extends Call {
  answered: (outcome: Outcome) => void
}

export interface FakeWorkspaceOptions {
  code?: string
  organizationName?: string | null
  /** How far this workspace's clock is ahead of the computer's. */
  clockAheadMs?: number
  tls?: { key: string; cert: string }
}

/** The workspace's side of contracts/file-server.json in memory: hands out calls, takes answers and files. */
export class FakeWorkspace {
  readonly syncs: SyncRequest[] = []
  readonly connects: unknown[] = []
  readonly received = new Map<string, Buffer>()
  readonly offered = new Map<string, Buffer>()
  readonly answers: { id: string; outcome: Outcome }[] = []
  connected = false
  left = false
  /** Answers every request with this status instead. */
  failWith: { status: number; headers?: Record<string, string>; body?: string } | null = null
  /** Decides for one request, before anything else happens to it. */
  intercept: ((request: IncomingMessage, response: ServerResponse) => boolean) | null = null
  update: unknown = null
  largestFile = Infinity
  /** What the next call finds under index 0, for a caller that cannot know the call's id before it is asked. */
  offerNext: Buffer | null = null
  url = ''
  /** The key of the server that connected last; the ones before it no longer open anything. */
  token = newToken()

  private readonly options: Required<Omit<FakeWorkspaceOptions, 'tls'>> & { tls?: FakeWorkspaceOptions['tls'] }
  private readonly waiting: Question[] = []
  private readonly working = new Map<string, Question>()
  private readonly sockets = new Set<Socket>()
  private server: http.Server | null = null
  private wake: () => void = () => {}
  private port = 0

  constructor(options: FakeWorkspaceOptions = {}) {
    this.options = { code: GOOD_CODE, organizationName: 'Berger Architekten', clockAheadMs: 0, ...options }
  }

  async start(): Promise<this> {
    const handle = (request: IncomingMessage, response: ServerResponse) => void this.handle(request, response).catch(() => response.destroy())
    this.server = this.options.tls ? https.createServer(this.options.tls, handle) : http.createServer(handle)
    this.server.on('connection', (socket) => {
      this.sockets.add(socket)
      socket.on('close', () => this.sockets.delete(socket))
    })
    await new Promise<void>((resolve) => this.server!.listen(this.port, '127.0.0.1', resolve))
    this.port = (this.server.address() as AddressInfo).port
    this.url = `${this.options.tls ? 'https' : 'http'}://localhost:${this.port}`
    return this
  }

  /** The line goes dead in the middle of everything; `start` brings the same address back. */
  async stop(): Promise<void> {
    const closed = new Promise<void>((resolve) => this.server?.close(() => resolve()))
    this.cutLines()
    await closed
  }

  cutLines(): void {
    for (const socket of this.sockets) socket.destroy()
  }

  revoke(): void {
    this.connected = false
    this.wake()
  }

  ask(name: string, args: Record<string, unknown>, { seconds = 30 }: { seconds?: number } = {}): { id: string; answer: Promise<Outcome> } {
    const id = randomUUID()
    if (this.offerNext) this.offered.set(`${id}/0`, this.offerNext)
    this.offerNext = null
    const deadlineAt = new Date(this.now() + seconds * 1000).toISOString()
    const answer = new Promise<Outcome>((answered) => this.waiting.push({ id, name, arguments: args, deadlineAt, answered }))
    this.wake()
    return { id, answer }
  }

  sha256(callId: string, index: number): string {
    return createHash('sha256').update(this.received.get(`${callId}/${index}`) ?? '').digest('hex')
  }

  private now(): number {
    return Date.now() + this.options.clockAheadMs
  }

  private reply(response: ServerResponse, status: number, body?: unknown): void {
    response.writeHead(status, { 'content-type': 'application/json', date: new Date(this.now()).toUTCString() })
    response.end(body === undefined ? undefined : JSON.stringify(body))
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (this.intercept?.(request, response)) return
    if (this.failWith) {
      request.resume()
      response.writeHead(this.failWith.status, { 'content-type': 'application/json', ...this.failWith.headers })
      response.end(this.failWith.body ?? '{"error":"away"}')
      return
    }
    const path = new URL(request.url ?? '/', 'http://fake').pathname
    if (path === '/api/file-server/connection' && request.method === 'POST') return this.connect(request, response)
    if (!this.connected || request.headers.authorization !== `Bearer ${this.token}`) return this.reply(response, 401, { error: 'unknown server' })
    if (path === '/api/file-server/connection' && request.method === 'DELETE') {
      this.connected = false
      this.left = true
      return this.reply(response, 200, {})
    }
    if (path === '/api/file-server/sync' && request.method === 'POST') return this.sync(request, response)
    const [, callId, what, index] = path.match(/^\/api\/file-server\/calls\/([^/]+)\/(result|files)(?:\/(\d+))?$/) ?? []
    if (callId && what === 'result' && request.method === 'POST') return this.take(callId, request, response)
    if (callId && what === 'files' && request.method === 'PUT') return this.receive(`${callId}/${index}`, request, response)
    if (callId && what === 'files' && request.method === 'GET') return this.offer(`${callId}/${index}`, response)
    this.reply(response, 404, { error: 'no such place' })
  }

  private async connect(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const asked = connectRequestSchema.safeParse(await jsonOf(request))
    if (!asked.success) return this.reply(response, 400, { error: 'invalid' })
    this.connects.push(asked.data)
    if (asked.data.code !== this.options.code) return this.reply(response, 401, { error: 'This code is not valid.' })
    this.connected = true
    this.token = newToken()
    this.reply(response, 201, { token: this.token, organizationName: this.options.organizationName })
  }

  private async sync(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const asked = syncRequestSchema.parse(await jsonOf(request))
    this.syncs.push(asked)
    const until = Date.now() + asked.waitSeconds * 1000
    let gone = false
    response.on('close', () => (gone = true))
    while (!gone && this.connected && (this.waiting.length === 0 || asked.free === 0) && Date.now() < until) {
      const woken = new Promise<void>((resolve) => (this.wake = resolve))
      await Promise.race([woken, sleep(Math.min(200, until - Date.now()))])
    }
    if (gone) return
    if (!this.connected) return this.reply(response, 401, { error: 'unknown server' })
    const handed = this.waiting.splice(0, asked.free)
    for (const question of handed) this.working.set(question.id, question)
    this.reply(response, 200, { calls: handed.map(({ answered: _, ...call }) => call), update: this.update })
  }

  private async take(callId: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const outcome = outcomeSchema.parse(await jsonOf(request))
    const question = this.working.get(callId)
    if (!question) return this.reply(response, 409, { error: 'nobody waits for this' })
    this.working.delete(callId)
    this.answers.push({ id: callId, outcome })
    question.answered(outcome)
    this.reply(response, 200, {})
  }

  private async receive(key: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (Number(request.headers['content-length']) > this.largestFile) return this.reply(response, 413, { error: 'too large' })
    const parts: Buffer[] = []
    for await (const part of request as AsyncIterable<Buffer>) parts.push(part)
    const file = Buffer.concat(parts)
    if (file.byteLength !== Number(request.headers['content-length'])) return this.reply(response, 400, { error: 'cut short' })
    this.received.set(key, file)
    this.reply(response, 200, {})
  }

  private offer(key: string, response: ServerResponse): void {
    const file = this.offered.get(key)
    if (!file) return this.reply(response, 404, { error: 'no such file' })
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(file.byteLength) })
    response.end(file)
  }
}

const newToken = (): string => randomBytes(48).toString('base64url')

async function jsonOf(request: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []
  for await (const part of request as AsyncIterable<Buffer>) parts.push(part)
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}
