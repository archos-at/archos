import { createHash, randomUUID } from 'node:crypto'
import type { CallResult, ConnectRequest, FileServerCallRequest, SharedFolder, SyncRequest, SyncResponse } from '../wire'

type Json = Record<string, unknown>
interface OnDisk {
  bytes: Uint8Array<ArrayBuffer>
  modified: string
}
export type Send = (method: string, path: string, init?: { body?: BodyInit | null; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>

class Refused extends Error {
  constructor(
    readonly code: 'not_found' | 'refused' | 'exists' | 'invalid',
    message: string
  ) {
    super(message)
  }
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const like = (name: string, wanted: string) => name.length === wanted.length && [...wanted].every((sign, index) => sign === '?' || sign === name[index])
const below = (folder: string, path: unknown) => [folder, path].filter(Boolean).join('/')

/** The program on an office’s server in memory: its disk is a map, its line to the workspace the routes themselves. */
export class FakeProgram {
  readonly disk = new Map<string, OnDisk>()
  readonly answered: FileServerCallRequest[] = []
  readonly updates: unknown[] = []
  folders: SharedFolder[] = [{ name: 'Projekte', saves: true, problem: null }]
  reading: SyncRequest['reading'] = null
  update: SyncRequest['update'] = null
  token = ''
  version = '0.1.0'
  knowsFingerprints = true
  knowsFolders = true
  /** Runs before a call is answered; what it returns is answered instead. */
  before: (call: FileServerCallRequest) => Promise<CallResult | void> = async () => undefined
  sentAs: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> = (bytes) => bytes
  private stopped = new AbortController()
  private listening = false
  private readonly working = new Map<string, Promise<void>>()
  private line: Promise<void> = Promise.resolve()

  constructor(
    private readonly send: Send,
    readonly name = 'SRV-BUERO',
    readonly machine: string = randomUUID()
  ) {}

  write(path: string, text: string, modified = '2026-11-20T08:00:00.000Z'): this {
    this.disk.set(path, { bytes: new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>, modified })
    return this
  }

  private readonly ids = new Map<string, string>()

  private idOf(folder: string): string {
    const id = this.ids.get(folder) ?? sha256(Buffer.from(`${this.machine} ${this.ids.size}`)).slice(0, 32)
    this.ids.set(folder, id)
    return id
  }

  rename(from: string, to: string): this {
    const now = (at: string): string => (at === from || at.startsWith(`${from}/`) ? `${to}${at.slice(from.length)}` : at)
    const moved = <Value>(entries: Map<string, Value>): void => {
      const all = [...entries].map(([at, value]) => [now(at), value] as const)
      entries.clear()
      for (const [at, value] of all) entries.set(at, value)
    }
    moved(this.disk)
    moved(this.ids)
    return this
  }

  whose = (code: string): Promise<Response> => this.send('GET', '/connection', { headers: { authorization: `Bearer ${code}` } })

  async connect(code: string, over: Partial<ConnectRequest> = {}): Promise<Response> {
    const { machine, name, version, folders } = this
    const response = await this.send('POST', '/connection', { body: JSON.stringify({ protocol: 1, code, machine, name, platform: 'windows', version, folders, ...over }) })
    if (response.ok) this.token = ((await response.clone().json()) as { token: string }).token
    return response
  }

  private asItself = (headers: Record<string, string> = {}) => ({ authorization: `Bearer ${this.token}`, ...headers })

  leave = () => this.send('DELETE', '/connection', { headers: this.asItself() })

  syncing(over: Partial<SyncRequest> = {}): Promise<Response> {
    const { version, folders, reading, update } = this
    const report = { protocol: 1, version, waitSeconds: 0, free: 8 - this.working.size, workingOn: [...this.working.keys()], folders, reading, update, ...over }
    return this.send('POST', '/sync', { body: JSON.stringify(report), headers: this.asItself(), signal: this.stopped.signal })
  }

  async once(over: Partial<SyncRequest> = {}): Promise<SyncResponse> {
    const { listening } = this
    if (listening) await this.endReportOnTheLine()
    try {
      const response = await this.syncing(over)
      if (!response.ok) throw new Error(`sync answered ${response.status}`)
      return (await response.json()) as SyncResponse
    } finally {
      if (listening) this.start()
    }
  }

  /** Works until `stop`, as the real one does: one report on the line at a time, the calls side by side. */
  start(): this {
    this.listening = true
    this.line = (async () => {
      while (!this.stopped.signal.aborted) {
        const response = await this.syncing({ waitSeconds: 5 })
        if (!response.ok) return
        const { calls, abandoned, update } = (await response.json()) as SyncResponse
        for (const id of abandoned) this.working.delete(id)
        if (update) this.updates.push(update)
        for (const call of calls) this.working.set(call.id, this.answer(call).finally(() => this.working.delete(call.id)))
      }
    })()
    return this
  }

  private async endReportOnTheLine(): Promise<void> {
    this.stopped.abort()
    await this.line
    this.stopped = new AbortController()
  }

  async stop(): Promise<void> {
    this.listening = false
    this.stopped.abort()
    await Promise.allSettled([this.line, ...this.working.values()])
  }

  async answer(call: FileServerCallRequest): Promise<void> {
    const outcome = (await this.before(call)) ?? (await this.outcomeOf(call))
    this.answered.push(call)
    await this.deliver(call.id, outcome)
  }

  deliver(callId: string, outcome: CallResult): Promise<Response> {
    const body = JSON.stringify(outcome)
    return this.send('POST', `/calls/${callId}/result`, { body, headers: this.asItself({ 'content-length': String(Buffer.byteLength(body)) }) })
  }

  async outcomeOf(call: FileServerCallRequest): Promise<CallResult> {
    try {
      return { outcome: 'completed', result: await this.tools[call.name](call.arguments, call.id) }
    } catch (error) {
      if (error instanceof Refused) return { outcome: 'failed', error: { code: error.code, message: error.message } }
      throw error
    }
  }

  private inside(folder: string, path: unknown): { path: string; size: number; modified: string }[] {
    const root = `${below(folder, path)}/`
    const found = [...this.disk].filter(([at]) => at.startsWith(root))
    if (found.length === 0) throw new Refused('not_found', `There is no folder “${path ?? folder}”.`)
    return found.map(([at, { bytes, modified }]) => ({ path: at.slice(folder.length + 1), size: bytes.length, modified }))
  }

  private page<Row>(rows: readonly Row[], { offset = 0, limit = 500 }: Json) {
    const [from, to] = [Number(offset), Number(offset) + Number(limit)]
    return { shown: rows.slice(from, to), total: rows.length, complete: to >= rows.length, ...(to < rows.length ? { next_offset: to } : {}) }
  }

  private readonly tools: Record<FileServerCallRequest['name'], (asked: Json, callId: string) => Json | Promise<Json>> = {
    list: (asked) => {
      if (asked.id !== undefined && this.knowsFolders) {
        const at = [...this.ids].find(([folder, id]) => id === asked.id && [...this.disk.keys()].some((at) => at.startsWith(`${folder}/`)) && folder.startsWith(`${String(asked.folder)}/`))?.[0]
        const entries = at ? [{ path: at.slice(String(asked.folder).length + 1), kind: 'folder', id: asked.id }] : []
        return { entries, total: entries.length, complete: true }
      }
      const withId = (path: string) => (asked.with_ids && this.knowsFolders ? { id: this.idOf(below(String(asked.folder), path)) } : {})
      const all = this.inside(String(asked.folder), asked.path)
      const start = asked.path ? `${String(asked.path)}/` : ''
      const wantsFiles = asked.name_contains !== undefined
      const levels = Number(asked.depth ?? 1)
      const files = all.filter(({ path }) => (wantsFiles ? path.toLowerCase().includes(String(asked.name_contains).toLowerCase()) : path.slice(start.length).split('/').length <= levels))
      const folders = wantsFiles ? [] : [...new Set(all.map(({ path }) => path.slice(start.length)).flatMap((path) => {
        const steps = path.split('/').slice(0, -1)
        return steps.slice(0, levels).map((_, at) => steps.slice(0, at + 1).join('/'))
      }))]
      const entries = [
        ...folders.map((name) => ({ path: `${start}${name}`, kind: 'folder', files: all.filter(({ path }) => path.startsWith(`${start}${name}/`)).length, ...withId(`${start}${name}`) })),
        ...files.map((file) => ({ ...file, kind: 'file' })),
      ]
      const { shown, ...page } = this.page(entries, asked)
      return { entries: shown, ...withId(String(asked.path ?? '')), ...page }
    },
    glob: (asked) => {
      const pattern = String(asked.pattern)
      const ending = pattern.replace(/^.*\*/, '')
      const names = pattern.replace(/^\{(.*)\}$/, '$1').split(',').map((name) => name.toLowerCase())
      const fits = pattern.includes('*') ? (path: string) => path.endsWith(ending) : (path: string) => names.some((name) => like(path.slice(path.lastIndexOf('/') + 1).toLowerCase(), name))
      const { shown, ...page } = this.page(this.inside(String(asked.folder), asked.path).filter(({ path }) => fits(path)), asked)
      return { files: shown, ...page }
    },
    grep: (asked) => {
      const all = this.inside(String(asked.folder), asked.path)
      const holds = all.filter(({ path }) => this.textOf(below(String(asked.folder), path)).includes(String(asked.pattern)))
      const linesOf = (path: string) => (asked.output_mode === 'content' ? { lines: [{ page: 1, text: this.textOf(below(String(asked.folder), path)) }] } : {})
      const { shown, ...page } = this.page(holds.map((file) => ({ ...file, count: 1, pages: [1], ...linesOf(file.path) })), asked)
      return { files: shown, ...page, searched: all.length, without_text: { count: 1, paths: ['Scan 1972.pdf'] }, partly_read: { count: 1, paths: ['Plansatz.pdf'] }, not_read_yet: { count: 0, paths: [] } }
    },
    read: (asked) => this.inside(String(asked.folder), undefined) && ({
      files: (asked.paths as string[]).map((path) => {
        const file = this.disk.get(below(String(asked.folder), path))
        return file ? { path, size: file.bytes.length, modified: file.modified, pages: 1, text: [{ page: 1, text: new TextDecoder().decode(file.bytes) }], cut: false } : { path, problem: 'not_found' }
      }),
    }),
    send: async (asked, callId) => {
      this.inside(String(asked.folder), undefined)
      const { path } = asked
      const file = this.disk.get(below(String(asked.folder), path))
      if (!file) return { path, problem: 'not_found' }
      const told = { path, size: file.bytes.length, modified: file.modified }
      if (asked.fingerprint && this.knowsFingerprints) return { ...told, sha256: sha256(file.bytes) }
      if (file.bytes.length > Number(asked.max_bytes)) return { ...told, problem: 'too_large' }
      const bytes = this.sentAs(file.bytes)
      const headers = this.asItself({ 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) })
      await this.send('PUT', `/calls/${callId}/file`, { body: bytes, headers })
      return { ...told, sha256: sha256(file.bytes) }
    },
    save: async (asked, callId) => {
      const path = below(String(asked.folder), asked.path)
      if (this.disk.has(path)) throw new Refused('exists', `“${String(asked.path)}” is there already.`)
      const response = await this.send('GET', `/calls/${callId}/file`, { headers: this.asItself() })
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (sha256(bytes) !== asked.sha256) throw new Refused('invalid', 'The file did not arrive whole.')
      this.disk.set(path, { bytes, modified: '2026-12-28T16:00:00.000Z' })
      return { path: asked.path, size: bytes.length, modified: '2026-12-28T16:00:00.000Z' }
    },
  }

  private textOf = (path: string): string => new TextDecoder().decode(this.disk.get(path)?.bytes)
}
