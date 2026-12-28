import http, { type IncomingHttpHeaders, type IncomingMessage } from 'node:http'
import https from 'node:https'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import tls from 'node:tls'
import { Problem } from '../config/problem.ts'

export interface Outgoing {
  size: number
  type: string
  stream: Readable
}

export interface Ask {
  method: string
  headers?: Record<string, string>
  body?: string | Outgoing
  /** How long the line may be silent. */
  silentMs: number
  signal?: AbortSignal
}

export interface Answer {
  status: number
  headers: IncomingHttpHeaders
  body: IncomingMessage
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const NEVER_THROUGH_PROXY = 'localhost,127.0.0.1,::1'
const CERTIFICATE_FAULTS = /^(CERT_|UNABLE_TO_|SELF_SIGNED|DEPTH_ZERO|ERR_TLS_CERT)/

/** The workspace's address as scheme and host. Only https, or http on this computer. */
export function workspaceOrigin(written: string): string {
  const address = /^[a-z]+:\/\//i.test(written.trim()) ? written.trim() : `https://${written.trim()}`
  if (!URL.canParse(address)) throw new Problem('address', { address: written })
  const { protocol, hostname, origin, username } = new URL(address)
  const allowed = protocol === 'https:' || (protocol === 'http:' && LOCAL_HOSTS.has(hostname))
  if (!allowed || !hostname || username) throw new Problem('address', { address: written })
  return origin
}

/** An office's own authority, such as a proxy that opens TLS, is known to the operating system and not to Node. */
export function trustSystemCertificates(): void {
  tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])])
}

interface Agents {
  http: http.Agent
  https: https.Agent
}

export class Network {
  private readonly kept: Agents
  /** A stream cannot be sent twice, so it never goes out on a line the other side may just have closed. */
  private readonly fresh: Agents

  constructor(proxy: string | null, env: Record<string, string | undefined> = process.env) {
    const proxyEnv = proxy
      ? { HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: [env.NO_PROXY ?? env.no_proxy, NEVER_THROUGH_PROXY].filter(Boolean).join(',') }
      : undefined
    const agents = (keepAlive: boolean): Agents => ({ http: new http.Agent({ keepAlive, proxyEnv }), https: new https.Agent({ keepAlive, proxyEnv }) })
    this.kept = agents(true)
    this.fresh = agents(false)
  }

  close(): void {
    for (const { http, https } of [this.kept, this.fresh]) {
      http.destroy()
      https.destroy()
    }
  }

  async ask(url: string, { method, headers, body, silentMs, signal }: Ask): Promise<Answer> {
    const secure = url.startsWith('https:')
    const file = typeof body === 'object' ? body : null
    const text = typeof body === 'string' ? Buffer.from(body) : null
    const agents = file ? this.fresh : this.kept
    const request = (secure ? https : http).request(url, {
      method,
      signal,
      agent: secure ? agents.https : agents.http,
      headers: {
        ...headers,
        ...(text ? { 'content-length': String(text.byteLength) } : {}),
        ...(file ? { 'content-length': String(file.size), 'content-type': file.type } : {}),
      },
    })
    const answer = new Promise<IncomingMessage>((resolve, reject) => {
      request.once('response', resolve)
      request.on('error', reject)
      request.setTimeout(silentMs, () => request.destroy(Object.assign(new Error('silent'), { code: 'ETIMEDOUT' })))
    })
    answer.catch(() => {})
    let fileFault: unknown
    try {
      if (file) await Promise.race([pipeline(wholeFile(file), request).catch((error) => (fileFault = error, answer)), answer])
      else request.end(text)
      const response = await answer
      if (file && !request.writableFinished) refuseTheRest(file.stream, response)
      return { status: response.statusCode ?? 0, headers: response.headers, body: response }
    } catch (error) {
      if (signal?.aborted) throw error
      if (fileFault instanceof FileFault) throw fileFault
      throw asProblem(error, url)
    }
  }
}

/** The file itself could not be sent: it broke off while it was read, or somebody saved it meanwhile. */
export class FileFault extends Error {}

async function* wholeFile({ stream, size }: Outgoing): AsyncGenerator<Buffer> {
  let sent = 0
  try {
    for await (const part of stream as AsyncIterable<Buffer>) {
      sent += part.byteLength
      if (sent > size) break
      yield part
    }
  } catch (error) {
    throw new FileFault('The file broke off while it was read.', { cause: error })
  }
  if (sent !== size) throw new FileFault('The file changed while it was read.')
}

function refuseTheRest(stream: Readable, response: IncomingMessage): void {
  stream.on('error', () => {})
  stream.destroy()
  response.on('error', () => {})
}

export function asProblem(error: unknown, url: string): Problem {
  if (error instanceof Problem) return error
  const code = String((error as NodeJS.ErrnoException)?.code ?? '')
  const details = { host: new URL(url).host, code: code || 'unknown' }
  if (CERTIFICATE_FAULTS.test(code)) return new Problem('certificate', details, error)
  if (code.startsWith('ERR_PROXY')) return new Problem('proxy', details, error)
  return new Problem('unreachable', details, error)
}

const MOST_JSON_BYTES = 16_000_000

export async function readJson(answer: Answer): Promise<unknown> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of answer.body as AsyncIterable<Buffer>) {
    size += part.byteLength
    if (size > MOST_JSON_BYTES) throw new Error('answer too long')
    parts.push(part)
  }
  const text = Buffer.concat(parts).toString('utf8')
  return text === '' ? null : JSON.parse(text)
}
