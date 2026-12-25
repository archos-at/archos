import { z } from 'zod'
import { InternalServiceUnavailableError } from '../internal-auth'
import { FilesDestinationUnsafe, filesCallerHeaders } from '../../workers/files-caller-token'
import { findCauseCode } from '../../workers/database-unavailable.js'
import {
  filesChangedSchema,
  filesDocumentSchema,
  filesFileSchema,
  filesLinkSchema,
  filesPageTextSchema,
  filesPagesSchema,
  filesPageWordsSchema,
  filesRefusedSchema,
  filesUsageSchema,
} from '../files-contract/zod.generated'
import type {
  FilesDeclared,
  FilesDeclaredAs,
  FilesDocument,
  FilesFile,
  FilesForm,
  FilesLink,
  FilesLinkWanted,
  FilesPageText,
  FilesPageWords,
  FilesRefused,
  FilesUsage,
  FilesZipWanted,
} from '../files-contract/types.generated'
import { FilesContractBroken, FilesRefusal, FilesUnreachable } from './refusal'
import { FILES_ROUTES } from './routes'

export { FilesContractBroken, FilesRefusal, FilesUnreachable }

const SECOND = 1000

export const FILES_PATIENCE_MS = {
  file: 5 * SECOND,
  document: 5 * SECOND,
  states: 5 * SECOND,
  page: 5 * SECOND,
  pages: 10 * SECOND,
  page_words: 10 * SECOND,
  usage: 5 * SECOND,
  adoptable_object: 10 * SECOND,
  link: 5 * SECOND,
  declare: 15 * SECOND,
  declare_many: 30 * SECOND,
  forget_file: 15 * SECOND,
  forget_document: 15 * SECOND,
  forget_home: 30 * SECOND,
  bytes: 15 * SECOND,
  thumbnail: 10 * SECOND,
  picture: 30 * SECOND,
  pdf: 120 * SECOND,
  zip: 60 * SECOND,
  upload: 600 * SECOND,
} as const satisfies Record<keyof typeof FILES_ROUTES, number>

const TRANSPORT_CODE = /^(E[A-Z]+|EAI_[A-Z]+|UND_ERR_[A-Z_]+)$/

export const transportCode = (error: unknown): string | undefined => findCauseCode(error, (code) => TRANSPORT_CODE.test(code))

const TIMED_OUT = 'TIMEOUT'

const ANSWERED_IN_BYTES: ReadonlySet<Route> = new Set<Route>(['bytes', 'thumbnail', 'picture', 'pdf', 'zip'])

type Route = keyof typeof FILES_ROUTES
type Query = Record<string, string | number | undefined>

export function filesUrl(): string {
  return (process.env.FILES_URL || 'http://localhost:8700').replace(/\/$/, '')
}

function address(route: Route, params: Record<string, string | number>, query: Query): string {
  const path = FILES_ROUTES[route].path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(String(params[name])))
  const asked = Object.entries(query).filter((entry): entry is [string, string | number] => entry[1] !== undefined)
  const search = new URLSearchParams(asked.map(([key, value]) => [key, String(value)])).toString()
  return `${filesUrl()}${path}${search ? `?${search}` : ''}`
}

interface Asked {
  params?: Record<string, string | number>
  query?: Query
  json?: unknown
  bytes?: { body: BodyInit; contentType: string; length?: number }
  headers?: Record<string, string>
  signal?: AbortSignal
}

async function credentials(organizationId: string): Promise<Record<string, string>> {
  const headers = await filesCallerHeaders({ organizationId, actor: 'web', filesUrl: filesUrl(), retiringToken: process.env.FILES_TOKEN }).catch((error: unknown) => {
    if (error instanceof FilesDestinationUnsafe) throw new InternalServiceUnavailableError('unsafe_destination', error.message)
    throw error
  })
  if (Object.keys(headers).length === 0) throw new InternalServiceUnavailableError('token_missing', 'neither FILES_SIGNING_KEY nor FILES_TOKEN is configured')
  return headers
}

async function ask(organizationId: string, route: Route, asked: Asked = {}): Promise<Response> {
  const headers: Record<string, string> = { ...(await credentials(organizationId)), ...asked.headers }
  let body: BodyInit | undefined
  if (asked.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(asked.json)
  } else if (asked.bytes) {
    headers['content-type'] = asked.bytes.contentType
    if (asked.bytes.length !== undefined) headers['content-length'] = String(asked.bytes.length)
    body = asked.bytes.body
  }
  const patience = new AbortController()
  const timer = setTimeout(() => patience.abort(), FILES_PATIENCE_MS[route])
  const signal = asked.signal ? AbortSignal.any([asked.signal, patience.signal]) : patience.signal
  const init: RequestInit & { duplex?: 'half' } = { method: FILES_ROUTES[route].method, headers, body, signal }
  if (body instanceof ReadableStream) init.duplex = 'half'
  let response: Response
  try {
    response = await fetch(address(route, asked.params ?? {}, asked.query ?? {}), init)
  } catch (error) {
    clearTimeout(timer)
    if (asked.signal?.aborted) throw error
    if (patience.signal.aborted) throw new FilesUnreachable(route, TIMED_OUT, error)
    const transport = transportCode(error)
    if (transport) throw new FilesUnreachable(route, transport, error)
    throw error
  }
  if (ANSWERED_IN_BYTES.has(route)) clearTimeout(timer)
  if (response.ok) return response
  clearTimeout(timer)
  const said = await response.text().catch(() => '')
  const refused = filesRefusedSchema.safeParse(parsedOrNull(said))
  if (refused.success) throw new FilesRefusal(route, response.status, refused.data)
  if (response.status < 500) throw new FilesContractBroken(route, response.status, said)
  throw new FilesRefusal(route, response.status, { error: 'unavailable', message: `the file service answered ${response.status}` })
}

function parsedOrNull(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function read<T>(schema: z.ZodType<T>, response: Promise<Response>): Promise<T> {
  return schema.parse(await (await response).json())
}

async function orNone<T>(found: Promise<T>, none: FilesRefused['error']): Promise<T | null> {
  try {
    return await found
  } catch (error) {
    if (error instanceof FilesRefusal && error.refused.error === none) return null
    throw error
  }
}

export interface FilesUpload {
  home: string
  limit?: number
  contentType: string
  body: BodyInit
  length?: number
  signal?: AbortSignal
}

export const files = {
  upload(organizationId: string, id: string, upload: FilesUpload): Promise<FilesFile> {
    const { home, limit, signal, ...bytes } = upload
    return read(filesFileSchema, ask(organizationId, 'upload', { params: { id }, query: { home, limit }, bytes, signal }))
  },

  copy(organizationId: string, id: string, copy: { from: string; home: string; limit?: number }): Promise<FilesFile> {
    return read(filesFileSchema, ask(organizationId, 'upload', { params: { id }, query: copy }))
  },

  async adopt(
    organizationId: string,
    id: string,
    adopted: { key: string; bucket: string | null; home: string; contentType: string },
  ): Promise<boolean> {
    const bytes = { body: '', contentType: adopted.contentType, length: 0 }
    const query = { home: adopted.home, adopt: adopted.key, adopt_bucket: adopted.bucket ?? undefined }
    try {
      await ask(organizationId, 'upload', { params: { id }, query, bytes })
      return true
    } catch (error) {
      if (!(error instanceof FilesRefusal)) throw error
      if (error.refused.error === 'already_stored') return true
      if (error.refused.error === 'no_such_file') return false
      throw error
    }
  },

  async adoptable(organizationId: string, old: { key: string; bucket: string | null }): Promise<boolean> {
    return (await orNone(ask(organizationId, 'adoptable_object', { query: { key: old.key, bucket: old.bucket ?? undefined } }), 'no_such_file')) !== null
  },

  file(organizationId: string, id: string): Promise<FilesFile | null> {
    return orNone(read(filesFileSchema, ask(organizationId, 'file', { params: { id } })), 'no_such_file')
  },

  bytes(organizationId: string, id: string, wanted: { form?: FilesForm; range?: string; signal?: AbortSignal } = {}): Promise<Response> {
    const headers = wanted.range ? { range: wanted.range } : undefined
    return ask(organizationId, 'bytes', { params: { id }, query: { form: wanted.form }, headers, signal: wanted.signal })
  },

  link(organizationId: string, id: string, wanted: FilesLinkWanted): Promise<FilesLink> {
    return read(filesLinkSchema, ask(organizationId, 'link', { params: { id }, json: wanted }))
  },

  thumbnail(organizationId: string, id: string): Promise<Response> {
    return ask(organizationId, 'thumbnail', { params: { id } })
  },

  async pages(organizationId: string, id: string, wanted: { from?: number; limit?: number } = {}): Promise<FilesPageText[]> {
    return (await read(filesPagesSchema, ask(organizationId, 'pages', { params: { id }, query: wanted }))).pages
  },

  page(organizationId: string, id: string, number: number): Promise<FilesPageText | null> {
    return orNone(read(filesPageTextSchema, ask(organizationId, 'page', { params: { id, number } })), 'no_such_file')
  },

  pageWords(organizationId: string, id: string, number: number): Promise<FilesPageWords | null> {
    return orNone(read(filesPageWordsSchema, ask(organizationId, 'page_words', { params: { id, number } })), 'no_such_file')
  },

  picture(organizationId: string, id: string, number: number, longSide?: number): Promise<Response> {
    return ask(organizationId, 'picture', { params: { id, number }, query: { long_side: longSide } })
  },

  async forgetFile(organizationId: string, id: string): Promise<void> {
    await orNone(ask(organizationId, 'forget_file', { params: { id } }), 'no_such_file')
  },

  async forgetHome(organizationId: string, home: string): Promise<void> {
    await ask(organizationId, 'forget_home', { params: { home } })
  },

  usage(organizationId: string): Promise<FilesUsage> {
    return read(filesUsageSchema, ask(organizationId, 'usage'))
  },

  pdf(organizationId: string, name: string, bytes: { body: BodyInit; contentType: string }, signal?: AbortSignal): Promise<Response> {
    return ask(organizationId, 'pdf', { query: { name }, bytes, signal })
  },

  zip(organizationId: string, wanted: FilesZipWanted, signal?: AbortSignal): Promise<Response> {
    return ask(organizationId, 'zip', { json: wanted, signal })
  },

  declare(organizationId: string, id: string, declared: FilesDeclared): Promise<FilesDocument> {
    return read(filesDocumentSchema, ask(organizationId, 'declare', { params: { id }, json: declared }))
  },

  async declareMany(organizationId: string, documents: FilesDeclaredAs[]): Promise<FilesDocument[]> {
    return (await read(filesChangedSchema, ask(organizationId, 'declare_many', { json: { documents } }))).documents
  },

  document(organizationId: string, id: string): Promise<FilesDocument | null> {
    return orNone(read(filesDocumentSchema, ask(organizationId, 'document', { params: { id } })), 'no_such_document')
  },

  async states(organizationId: string, documents: string[]): Promise<FilesDocument[]> {
    return (await read(filesChangedSchema, ask(organizationId, 'states', { json: { documents } }))).documents
  },

  async forgetDocument(organizationId: string, id: string): Promise<void> {
    await orNone(ask(organizationId, 'forget_document', { params: { id } }), 'no_such_document')
  },
}
