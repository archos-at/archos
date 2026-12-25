import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { configuredAppOrigin } from '@/lib/app-origin'
import { PRODUCT_NAME } from '@/lib/brand'
import { withAiGeneratedMeta } from './ai-generated-meta'
import { type BackendOperation, toMcpContent } from './backend-operations'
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
import { EVIDENCE_KEY, MAX_EVIDENCE_CHARS, evidenceOf } from './evidence-record'
import { isRecord } from './json-record'
import { runFile, withRunFiles } from './run-files'
import { withLinks } from './links'
import { type AgentOperation, annotationsOf } from './operation'
import { RECORDS_META_KEY } from './records-meta'
import { type Asked, type Receipt, callOfRoute, printAnswer, printOutsideAnswer, printReceipt, printText } from './print'

type Structured = Record<string, unknown>

function structuredOf(value: unknown): Structured {
  return isRecord(value) ? value : { result: value }
}

export function said(text: string, value: unknown): CallToolResult {
  return { content: [{ type: 'text', text }], structuredContent: structuredOf(value) }
}

export function textOf(result: CallToolResult): string | undefined {
  return result.content
    ?.filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join('\n')
}

/** What a script-run call of an operation resolves to. */
export function valueOf(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent
  const text = textOf(result)
  if (text === undefined) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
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

function operationUri(opName: string, name: string): string {
  return `workspace://operation/${opName}/${name.replace(SAFE_URI_SEGMENT, '_')}`
}

function binaryResult(opName: string, file: BinaryBody): CallToolResult {
  const mimeType = file.contentType?.split(';')[0]?.trim() || 'application/octet-stream'
  const label = file.filename ? `"${file.filename}", ` : ''
  if (file.stream) return withRunFiles({ content: [] }, [runFile(opName, file.filename, mimeType, file.bytes, file.stream, file.admitted)])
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
  return {
    content: [
      { type: 'text', text: `Returned ${label}${mimeType}, ${sizeText(file.bytes)}, as the attached resource.` },
      { type: 'resource', resource: { uri: operationUri(opName, file.filename ?? 'result'), mimeType, blob: file.base64 } },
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
    structuredContent: { redirect: true, location },
  }
}

function oversizedResult(op: AgentOperation | BackendOperation, body: OversizedBody): CallToolResult {
  const opName = op.name
  return failure(
    `${opName} answered with more than ${sizeText(MAX_TEXT_BYTES)} of ${body.contentType || 'text'}` +
      (body.bytes === null ? '' : ` (${sizeText(body.bytes)})`) +
      ', so it was not read. Ask for less: a smaller limit, a filter this operation takes, or one item by its id.'
  )
}

export type Printing = Pick<Receipt, 'before' | 'mayCall'> & { readonly page?: number }

export function fromOperationResult(
  op: AgentOperation,
  result: OperationResult,
  input: OperationInput = {},
  origin: string | null = configuredAppOrigin(),
  { page, ...receipt }: Printing = {},
): CallToolResult {
  if (isOversizedBody(result.body)) return oversizedResult(op, result.body)
  if (!result.ok) return refusalResult(result)
  if (isBinaryBody(result.body)) return binaryResult(op.name, result.body)
  if (isRedirectBody(result.body)) return redirectResult(op.name, result.body.location)
  const body = withLinks(op, input, result.body, origin)
  const asked = { call: callOfRoute(op.name, input), page }
  const outside = op.outsideAnswer?.(result.body)
  if (outside) {
    const printed = printOutsideAnswer(asked, outside, input.idempotencyKey !== undefined)
    const answered = said(printed, result.body)
    return outside.failed ? answered : withRecords(answered, { [EVIDENCE_KEY]: printed.slice(0, MAX_EVIDENCE_CHARS) })
  }
  const { pictures, rest } = op.picturesIn?.(body) ?? { pictures: [], rest: body }
  const text = annotationsOf(op).readOnlyHint ? printAnswer(op, asked, rest) : printReceipt(asked, { op, input, body: rest, replayed: result.replayed, ...receipt })
  const answer = said(text, body)
  if ((page ?? 1) === 1) answer.content.push(...pictures.map(({ mimeType, base64 }) => ({ type: 'image' as const, mimeType, data: base64 })))
  const evidence = evidenceOf(result.body)
  return withAiGeneratedMeta(op, result.body, evidence === undefined ? answer : withRecords(answer, { [EVIDENCE_KEY]: evidence }))
}

export const SOURCES_KEY = 'sources'

export function sourcesOf(op: BackendOperation, body: unknown): readonly Record<string, unknown>[] | undefined {
  if (!op.answersWithSources || !isRecord(body)) return undefined
  const sources = body[SOURCES_KEY]
  return Array.isArray(sources) ? sources.filter(isRecord) : []
}

export function withRecords(answer: CallToolResult, records: Records): CallToolResult {
  return { ...answer, _meta: { ...answer._meta, [RECORDS_META_KEY]: records } }
}

export function recordsIn(answer: CallToolResult): Records {
  const records = answer._meta?.[RECORDS_META_KEY]
  return isRecord(records) ? records : {}
}

export const RECORD_KEYS = ['reads', 'measurements', 'read', 'data', 'counts', 'looks', 'literal', 'grounding', 'plan', EVIDENCE_KEY] as const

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

function attachedFile(op: BackendOperation, body: unknown, reader: BackendReader): CallToolResult['content'] {
  const data = isRecord(body) ? body.data : undefined
  const file = isRecord(data) ? data.file : undefined
  if (!op.answersWithRecords || reader.signedTurn || reader.codeRun || !isRecord(file)) return []
  const { name, mediaType, text } = file
  if (typeof name !== 'string' || typeof mediaType !== 'string' || typeof text !== 'string') return []
  return [{ type: 'resource', resource: { uri: operationUri(op.name, name), mimeType: mediaType, text } }]
}

function textAnswer(op: BackendOperation, value: unknown, body: unknown, reader: BackendReader, asked: Asked): CallToolResult {
  const blocks = Array.isArray(value) ? toMcpContent(value) : [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }]
  const records = recordsOf(op, body)
  const filed = { ...records, ...(reader.signedTurn && op.answersWithRecords ? picked(body, SIGNED_TURN_KEYS) : {}) }
  const text = blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n')
  const attached = [...blocks.filter((block) => block.type !== 'text'), ...attachedFile(op, body, reader)]
  const result: CallToolResult = {
    content: [...(text === '' ? [] : [{ type: 'text' as const, text: printText(text, asked, op.answersWithSources === true) }]), ...((asked.page ?? 1) > 1 ? [] : attached)],
  }
  if (records) result._meta = { [RECORDS_META_KEY]: filed }
  if (reader.codeRun) result.structuredContent = { result: text, ...records }
  return result
}

export function fromBackendResult(op: BackendOperation, result: OperationResult, reader: BackendReader = {}, asked: Asked = { call: { name: op.name, input: {} } }): CallToolResult {
  if (isOversizedBody(result.body)) return oversizedResult(op, result.body)
  if (!result.ok) return refusalResult(result)
  const value = isRecord(result.body) && 'result' in result.body ? result.body.result : result.body
  if (isRecord(value) && !op.answersWithRecords) return said(printAnswer(op, asked, value), value)
  return textAnswer(op, value, result.body, reader, asked)
}
