import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { configuredAppOrigin } from '@/lib/app-origin'
import { PRODUCT_NAME } from '@/lib/brand'
import { withAiGeneratedMeta } from './ai-generated-meta'
import { type BackendOperation, type JsonSchemaObject, toMcpContent } from './backend-operations'
import { APP_TOOLS, APP_VIEWS } from './catalog/app-views'
import {
  type BinaryBody,
  MAX_INLINE_BYTES,
  MAX_TEXT_BYTES,
  type OperationInput,
  type OperationResult,
  type OversizedBody,
  isBinaryBody,
  isOversizedBody,
  isRedirectBody,
} from './dispatch'
import { refusalResult } from './door-problem'
import { EVIDENCE_KEY, evidenceOf } from './evidence-record'
import { isRecord } from './json-record'
import { withLinks } from './links'
import type { AgentOperation } from './operation'

export const MAX_RESULT_CHARS = 40_000

const GENERIC_NARROWING_HINT = 'Narrow the call to page through it: pass a smaller limit or filters in input.query, or fetch one item by id.'

export function narrowingHint(op: { readonly query?: z.ZodObject; readonly inputSchema?: JsonSchemaObject }): string {
  const names = op.inputSchema
    ? Object.keys(op.inputSchema.properties ?? {}).filter((name) => name !== 'projectId')
    : Object.keys(op.query?.shape ?? {})
  if (names.length === 0) {
    return (
      'This operation has no limit or filter, so its answer cannot be narrowed here. ' +
      'Use a narrower operation (search-operations with this domain lists them), or one that fetches a single item by id.'
    )
  }
  const where = op.inputSchema ? 'in input' : 'in input.query'
  return `Narrow the call with the parameters this operation takes (${names.join(', ')}) ${where}, or fetch one item by id with a narrower operation.`
}

function renderText(value: unknown, hint = GENERIC_NARROWING_HINT): { text: string; truncated: boolean } {
  const full = typeof value === 'string' ? value : (JSON.stringify(value) ?? 'null')
  if (full.length <= MAX_RESULT_CHARS) return { text: full, truncated: false }
  const note =
    `\n\n[Truncated: showing ${MAX_RESULT_CHARS} of ${full.length} characters. ` +
    `${hint}]`
  return { text: full.slice(0, MAX_RESULT_CHARS) + note, truncated: true }
}

const VIEW_DATA_OPERATIONS: ReadonlySet<string> = new Set<string>([
  ...APP_VIEWS.flatMap((view) => view.drawsResultOf),
  ...APP_TOOLS.map((tool) => tool.operation),
])

export function structuredOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : { result: value }
}

export function success(value: unknown, hint?: string, keepStructured = false): CallToolResult {
  const structured = structuredOf(value)
  const { text, truncated } = renderText(typeof value === 'string' ? value : structured, hint)
  const result: CallToolResult = { content: [{ type: 'text', text }] }
  if (!truncated || keepStructured) result.structuredContent = structured
  return result
}

export function failure(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

function sizeText(bytes: number | null): string {
  if (bytes === null) return 'an unknown size'
  if (bytes < 1024) return `${bytes} bytes`
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

const SAFE_URI_SEGMENT = /[^\w.-]+/g

function binaryResult(opName: string, file: BinaryBody): CallToolResult {
  const mimeType = file.contentType?.split(';')[0]?.trim() || 'application/octet-stream'
  const label = file.filename ? `"${file.filename}", ` : ''
  if (file.tooLarge || file.base64 === undefined) {
    return {
      content: [
        {
          type: 'text',
          text:
            `The file (${label}${mimeType}, ${sizeText(file.bytes)}) is over the ${sizeText(MAX_INLINE_BYTES)} ` +
            'limit for sending a file in a tool result, so it was not sent. ' +
            'For a document, read its text in pages with the passage reader (named by its file name), or call document-get `view: download` for a ' +
            'time-limited link the person can open. Otherwise ask the person to download it in ' + PRODUCT_NAME + '.',
        },
      ],
    }
  }
  const name = (file.filename ?? 'result').replace(SAFE_URI_SEGMENT, '_')
  return {
    content: [
      { type: 'text', text: `Returned ${label}${mimeType}, ${sizeText(file.bytes)}, as the attached resource.` },
      { type: 'resource', resource: { uri: `workspace://operation/${opName}/${name}`, mimeType, blob: file.base64 } },
    ],
  }
}

function redirectResult(opName: string, location: string): CallToolResult {
  return {
    content: [
      {
        type: 'text',
        text: `The file is at a time-limited link. Open it soon: the link expires, and ${opName} mints a fresh one.`,
      },
      { type: 'resource_link', uri: location, name: opName, description: 'Expires shortly; request it again when needed.' },
    ],
  }
}

function oversizedResult(op: AgentOperation | BackendOperation, body: OversizedBody): CallToolResult {
  const opName = op.name
  return failure(
    `${opName} answered with more than ${sizeText(MAX_TEXT_BYTES)} of ${body.contentType || 'text'}` +
      (body.bytes === null ? '' : ` (${sizeText(body.bytes)})`) +
      `, so it was not read. ${narrowingHint(op)}`
  )
}

export function fromOperationResult(
  op: AgentOperation,
  result: OperationResult,
  input: OperationInput = {},
  origin: string | null = configuredAppOrigin(),
  forView = false,
  presented = false,
): CallToolResult {
  if (isOversizedBody(result.body)) return oversizedResult(op, result.body)
  if (!result.ok) return refusalResult(result)
  if (isBinaryBody(result.body)) return binaryResult(op.name, result.body)
  if (isRedirectBody(result.body)) return redirectResult(op.name, result.body.location)
  const keep = presented || (forView && VIEW_DATA_OPERATIONS.has(op.name))
  const answer = success(withLinks(op, input, result.body, origin), narrowingHint(op), keep)
  const evidence = evidenceOf(result.body)
  return withAiGeneratedMeta(op, result.body, evidence === undefined ? answer : withRecords(answer, { [EVIDENCE_KEY]: evidence }))
}

export const SOURCES_KEY = 'sources'

export function sourcesOf(op: BackendOperation, body: unknown): readonly Record<string, unknown>[] | undefined {
  if (!op.answersWithSources || !isRecord(body)) return undefined
  const sources = body[SOURCES_KEY]
  return Array.isArray(sources) ? sources.filter(isRecord) : []
}

export const RECORDS_META_KEY = 'workspace/records'

export function withRecords(answer: CallToolResult, records: Records): CallToolResult {
  return { ...answer, _meta: { ...answer._meta, [RECORDS_META_KEY]: records } }
}

export const RECORD_KEYS = ['reads', 'measurements', 'read', 'data', 'counts', 'looks', 'literal', 'grounding', EVIDENCE_KEY] as const

const SIGNED_TURN_KEYS = ['collections', 'spans'] as const

type Records = Readonly<Record<string, unknown>>

export function recordsOf(op: BackendOperation, body: unknown): Records | undefined {
  const sources = sourcesOf(op, body)
  const kept = op.answersWithRecords ? picked(body, RECORD_KEYS) : undefined
  return sources || kept ? { ...(sources ? { [SOURCES_KEY]: sources } : {}), ...kept } : undefined
}

function picked(body: unknown, keys: readonly string[]): Records {
  return isRecord(body) ? Object.fromEntries(keys.flatMap((key) => (body[key] === undefined ? [] : [[key, body[key]]]))) : {}
}

export interface BackendReader {
  readonly codeRun?: boolean
  readonly signedTurn?: boolean
}

function textAnswer(op: BackendOperation, value: unknown, body: unknown, reader: BackendReader): CallToolResult {
  const blocks = Array.isArray(value) ? toMcpContent(value) : [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }]
  const hint = narrowingHint(op)
  const records = recordsOf(op, body)
  const filed = { ...records, ...(reader.signedTurn && op.answersWithRecords ? picked(body, SIGNED_TURN_KEYS) : {}) }
  const result: CallToolResult = {
    content: blocks.map((block) => (block.type === 'text' ? { type: 'text' as const, text: renderText(block.text, hint).text } : block)),
  }
  if (records) result._meta = { [RECORDS_META_KEY]: filed }
  if (reader.codeRun) {
    const said = blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n')
    result.structuredContent = { result: said, ...records }
  }
  return result
}

export function fromBackendResult(op: BackendOperation, result: OperationResult, reader: BackendReader = {}): CallToolResult {
  if (isOversizedBody(result.body)) return oversizedResult(op, result.body)
  if (!result.ok) return refusalResult(result)
  const value = isRecord(result.body) && 'result' in result.body ? result.body.result : result.body
  if (isRecord(value) && !op.answersWithRecords) return success(value, narrowingHint(op), reader.codeRun)
  return textAnswer(op, value, result.body, reader)
}
