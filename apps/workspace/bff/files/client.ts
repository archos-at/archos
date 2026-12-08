import { z } from 'zod'
import { internalServiceHeaders } from '../internal-auth'
import {
  FILES_ROUTES,
  filesChangedSchema,
  filesDocumentSchema,
  filesFileSchema,
  filesLinkSchema,
  filesPageTextSchema,
  filesPagesSchema,
  filesRefusedSchema,
  filesUsageSchema,
  type FilesDeclared,
  type FilesDeclaredAs,
  type FilesDocument,
  type FilesFile,
  type FilesForm,
  type FilesLink,
  type FilesLinkWanted,
  type FilesPacked,
  type FilesPageText,
  type FilesRefused,
  type FilesUsage,
} from '../files-contract.generated'

const ORGANIZATION_HEADER = 'x-organization-id'

type Route = keyof typeof FILES_ROUTES
type Query = Record<string, string | number | undefined>

export class FilesRefusal extends Error {
  constructor(
    readonly route: Route,
    readonly status: number,
    readonly refused: FilesRefused
  ) {
    super(`the file service refused ${route}: ${refused.error} (${refused.message})`)
    this.name = 'FilesRefusal'
  }
}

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

async function ask(organizationId: string, route: Route, asked: Asked = {}): Promise<Response> {
  const headers: Record<string, string> = {
    ...internalServiceHeaders(filesUrl()),
    [ORGANIZATION_HEADER]: organizationId,
    ...asked.headers,
  }
  let body: BodyInit | undefined
  if (asked.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(asked.json)
  } else if (asked.bytes) {
    headers['content-type'] = asked.bytes.contentType
    if (asked.bytes.length !== undefined) headers['content-length'] = String(asked.bytes.length)
    body = asked.bytes.body
  }
  const init: RequestInit & { duplex?: 'half' } = { method: FILES_ROUTES[route].method, headers, body, signal: asked.signal }
  if (body instanceof ReadableStream) init.duplex = 'half'
  const response = await fetch(address(route, asked.params ?? {}, asked.query ?? {}), init)
  if (response.ok) return response
  const refused = filesRefusedSchema.safeParse(await response.json().catch(() => null))
  throw new FilesRefusal(
    route,
    response.status,
    refused.success ? refused.data : { error: 'unavailable', message: `the file service answered ${response.status}` }
  )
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

  zip(organizationId: string, entries: FilesPacked[], signal?: AbortSignal): Promise<Response> {
    return ask(organizationId, 'zip', { json: { entries }, signal })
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
