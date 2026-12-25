import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileAllowance } from './run-files'
import { type ActingOrigin, type ActingReader, runAsActingSession } from './acting-session'
import { IDEMPOTENCY_HEADER, oncePerKey } from './door-idempotency'
import { asChoice, asQueryText } from './input-coerce'
import { type Fault, faultsOf } from './input-faults'
import { faultsText } from './input-reasons'
import { type AgentOperation, annotationsOf, pathParams, withInputDefaults } from './operation'
import { type UploadBody, decodeBase64 } from './upload-wire'

const DISPATCH_ORIGIN = 'http://piloti.mcp.internal'

export interface OperationInput {
  readonly params?: Record<string, string>
  readonly query?: Record<string, unknown>
  readonly body?: unknown
  readonly ifMatch?: string
  readonly idempotencyKey?: string
}

export const MAX_INLINE_BYTES = 5 * 1024 * 1024

export interface BinaryBody {
  readonly binary: true
  readonly contentType: string | null
  readonly bytes: number | null
  readonly filename?: string
  readonly base64?: string
  readonly tooLarge?: true
  /** The bytes, unread and uncapped, for a caller that puts them on disk. */
  readonly stream?: ReadableStream<Uint8Array>
  readonly admitted?: number
}

export const MAX_TEXT_BYTES = 5 * 1024 * 1024

export interface OversizedBody {
  readonly oversized: true
  readonly contentType: string
  readonly bytes: number | null
}

export function isOversizedBody(value: unknown): value is OversizedBody {
  return typeof value === 'object' && value !== null && (value as { oversized?: unknown }).oversized === true
}

export interface RedirectBody {
  readonly redirect: true
  readonly location: string
}

export function isBinaryBody(value: unknown): value is BinaryBody {
  return typeof value === 'object' && value !== null && (value as { binary?: unknown }).binary === true
}

export function isRedirectBody(value: unknown): value is RedirectBody {
  return typeof value === 'object' && value !== null && (value as { redirect?: unknown }).redirect === true
}

export interface OperationResult {
  readonly status: number
  readonly ok: boolean
  readonly body: unknown
  readonly replayed?: true
}

const INPUT_KEYS = ['params', 'query', 'body', 'ifMatch', 'idempotencyKey'] as const

export interface RefusedInput {
  readonly input: OperationInput
  readonly faults: readonly Fault[]
}

export class OperationInputError extends Error {
  constructor(
    message: string,
    readonly refused?: RefusedInput,
  ) {
    super(message)
    this.name = 'OperationInputError'
  }
}

export function resolvePath(op: AgentOperation, params: Record<string, string> = {}): string {
  const missing = pathParams(op.path).filter((name) => !params[name])
  if (missing.length > 0) {
    throw new OperationInputError(`${op.name} needs ${missing.map((name) => `"${name}"`).join(', ')}`)
  }
  return op.path.replace(/\[(?:\.\.\.)?([^\]]+)\]/g, (_, name: string) =>
    encodeURIComponent(params[name] as string),
  )
}

export function searchParamsOf(query: Record<string, unknown> = {}): URLSearchParams {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue
    const values = Array.isArray(value) ? value : [value]
    for (const item of values) {
      search.append(key, typeof item === 'object' ? JSON.stringify(item) : String(item))
    }
  }
  return search
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export function filenameFromDisposition(header: string | null): string | undefined {
  if (!header) return undefined
  const extended = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header)?.[1]
  if (extended) {
    try {
      return decodeURIComponent(extended.trim())
    } catch {
      // Fall through to the plain form.
    }
  }
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/.exec(header)
  const name = (plain?.[1] ?? plain?.[2])?.trim().replace(/\\(.)/g, '$1')
  return name || undefined
}

async function readAtMost(response: Response, max: number): Promise<Uint8Array | null> {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

function namedBy(response: Response): { filename?: string } {
  const filename = filenameFromDisposition(response.headers.get('content-disposition'))
  return filename ? { filename } : {}
}

async function readBinary(response: Response, contentType: string | null): Promise<BinaryBody> {
  const size = declaredLength(response)
  const named = namedBy(response)
  if (size !== null && size > MAX_INLINE_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    return { binary: true, contentType, bytes: size, ...named, tooLarge: true }
  }
  const bytes = await readAtMost(response, MAX_INLINE_BYTES)
  if (!bytes) return { binary: true, contentType, bytes: size, ...named, tooLarge: true }
  return {
    binary: true,
    contentType,
    bytes: bytes.byteLength,
    ...named,
    base64: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64'),
  }
}

function declaredLength(response: Response): number | null {
  const header = response.headers.get('content-length')
  const value = Number(header)
  return header !== null && Number.isFinite(value) ? value : null
}

async function readText(response: Response, contentType: string): Promise<string | OversizedBody> {
  const size = declaredLength(response)
  if (size !== null && size > MAX_TEXT_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    return { oversized: true, contentType, bytes: size }
  }
  const bytes = await readAtMost(response, MAX_TEXT_BYTES)
  if (!bytes) return { oversized: true, contentType, bytes: size }
  return new TextDecoder().decode(bytes)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function isFile(response: Response, type: string): boolean {
  if (!response.ok || response.status === 204 || !response.body) return false
  return response.headers.has('content-disposition') || !(type.includes('json') || type.startsWith('text/'))
}

export async function readResponseBody(response: Response, takesFile = false): Promise<unknown> {
  const type = response.headers.get('content-type') ?? ''
  if (response.status === 204) return null
  const location = response.headers.get('location')
  if (REDIRECT_STATUSES.has(response.status) && location) return { redirect: true, location }
  if (takesFile && isFile(response, type)) {
    return { binary: true, contentType: type || null, bytes: declaredLength(response), ...namedBy(response), stream: response.body }
  }
  if (type.includes('json') || type.startsWith('text/')) {
    const text = await readText(response, type)
    if (typeof text !== 'string') return text
    return type.includes('json') ? parseJson(text) : text
  }
  const binary = await readBinary(response, type || null)
  return !type && binary.bytes === 0 ? null : binary
}

export function checkedInput(op: AgentOperation, given: OperationInput): OperationInput {
  const input = withInputDefaults(op.rewriteInput ? { ...given, ...op.rewriteInput(given) } : given, op.inputDefaults)
  if (!annotationsOf(op).readOnlyHint) return input
  return {
    ...input,
    ...(op.query && input.query ? { query: asQueryText(op.query, input.query) as Record<string, unknown> } : {}),
    ...(op.body && input.body !== undefined ? { body: asChoice(op.body, input.body) } : {}),
  }
}

export function validateOperationInput(op: AgentOperation, given: OperationInput): OperationInput {
  const input = checkedInput(op, given)
  const faults = faultsOf(op, input)
  if (faults.length > 0) throw new OperationInputError(faultsText(op, input, faults), { input, faults })
  return Object.fromEntries(INPUT_KEYS.flatMap((key) => (input[key] === undefined ? [] : [[key, input[key]]]))) as OperationInput
}

export function formDataOf(body: UploadBody): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(body.fields ?? {})) {
    if (typeof value === 'string' && value !== '') form.append(key, value)
  }
  for (const file of body.files ?? []) {
    const bytes = decodeBase64(file.contentBase64)
    if (!bytes) throw new OperationInputError('files: contentBase64 is not valid base64 or is over the size cap')
    form.append('file', new File([bytes], file.name, { type: file.mimeType || 'application/octet-stream' }))
  }
  return form
}

function requestInit(op: AgentOperation, input: OperationInput): Pick<RequestInit, 'headers' | 'body'> {
  const headers: Record<string, string> = {}
  if (input.ifMatch) headers['if-match'] = input.ifMatch
  if (input.idempotencyKey) headers[IDEMPOTENCY_HEADER.toLowerCase()] = input.idempotencyKey
  if (op.method === 'GET') return { headers }
  if (op.bodyEncoding === 'multipart') {
    return { headers, body: formDataOf((input.body ?? {}) as UploadBody) }
  }
  if (input.body === undefined && !op.body) return { headers }
  if (op.bodyEncoding === 'raw') {
    const bytes = decodeBase64((input.body as { contentBase64: string }).contentBase64)
    if (!bytes) throw new OperationInputError('contentBase64 is not valid base64 or is over the size cap')
    headers['content-type'] = 'application/octet-stream'
    headers['content-length'] = String(bytes.byteLength)
    return { headers, body: bytes }
  }
  headers['content-type'] = 'application/json'
  return { headers, body: JSON.stringify(input.body ?? {}) }
}

export async function callOperation(
  op: AgentOperation,
  input: OperationInput,
  session: AuthorizedSession,
  reader: ActingReader = 'person',
  { takesFiles, ...origin }: ActingOrigin & { takesFiles?: FileAllowance } = {},
): Promise<OperationResult> {
  const checked = validateOperationInput(op, input)
  const url = new URL(resolvePath(op, checked.params), DISPATCH_ORIGIN)
  url.search = searchParamsOf(checked.query).toString()

  const request = new Request(url, { method: op.method, ...requestInit(op, checked) })

  const routeModule = await op.load()
  const handler = routeModule[op.method]
  if (!handler) throw new Error(`${op.path} exports no ${op.method} handler`)

  let admitted = 0
  const admitFile = takesFiles
    ? (name: string, bytes: number) => {
        takesFiles.take(name, bytes, admitted)
        admitted = bytes
      }
    : undefined

  const run = async () => {
    const response = await runAsActingSession(
      session,
      () => handler(request, { params: Promise.resolve(checked.params ?? {}) }),
      reader,
      admitFile ? { ...origin, admitFile } : origin,
    )
    // A write's answer is kept for a repeat of its key, so it is read whole.
    const read = await readResponseBody(response, takesFiles !== undefined && op.binaryResponse !== undefined && annotationsOf(op).readOnlyHint)
    const body = admitted > 0 && isBinaryBody(read) ? { ...read, admitted } : read
    return { status: response.status, ok: response.ok || isRedirectBody(body), body }
  }
  const within = op.outsideAnswer && origin.turn ? `chat:${origin.turn.conversationId}` : undefined
  return oncePerKey(op, checked, session, annotationsOf(op).readOnlyHint, run, within)
}
