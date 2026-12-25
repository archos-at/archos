import { changeDocuments } from '@/lib/documents/document-changes'
import { z } from 'zod'
import {
  BIN_PAGE_MAX,
  binListingSchema,
  documentRestoreResultSchema,
  type BinEntryWire,
  type BinListingWire,
  type DocumentRestoreResult,
} from '@/lib/projects/folder-bin-wire'
import { ApiRequestError } from './api-error'

export type FolderBinEntry = BinEntryWire
export type FolderBinListing = BinListingWire

const RestoreSchema = z.object({
  restoredTo: z.enum(['original', 'root']),
  folders: z.number(),
  documents: z.number(),
})

export type RestoreFolderResult = z.infer<typeof RestoreSchema>

const CountsSchema = z.object({
  documents: z.number(),
  folders: z.number(),
  memoryNotes: z.number(),
  answers: z.number(),
  conversations: z.number(),
  reports: z.number(),
  tracesErased: z.number(),
})

const PurgeSchema = z.object({ status: z.string(), counts: CountsSchema })

export const DELETED_FOLDER_CONTENT_POLICIES = ['unchanged', 'project', 'admins', 'remove'] as const
export type DeletedFolderContentPolicy = (typeof DELETED_FOLDER_CONTENT_POLICIES)[number]

const PolicySchema = z.object({ policy: z.enum(DELETED_FOLDER_CONTENT_POLICIES) })

export class FolderBinRequestError extends ApiRequestError {
  constructor(
    message: string,
    status: number,
    readonly reason: string | null,
    readonly folderName: string | null = null
  ) {
    super(message, status)
  }
}

async function request<T>(url: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
  const response = await (init.method === 'GET' ? fetch(url, init) : changeDocuments(url, init))
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const record = (body ?? {}) as { error?: unknown; details?: { reason?: unknown; folderName?: unknown } }
    const message = typeof record.error === 'string' ? record.error : `Request failed: ${response.status}`
    const reason = typeof record.details?.reason === 'string' ? record.details.reason : null
    const folderName = typeof record.details?.folderName === 'string' ? record.details.folderName : null
    throw new FolderBinRequestError(message, response.status, reason, folderName)
  }
  return schema.parse(await response.json())
}

export function listFolderBin(binPath: string, cursor?: string): Promise<FolderBinListing> {
  const query = new URLSearchParams({ limit: String(BIN_PAGE_MAX), ...(cursor ? { cursor } : {}) })
  return request(`${binPath}?${query.toString()}`, { method: 'GET' }, binListingSchema)
}

export function restoreDocument(documentId: string): Promise<DocumentRestoreResult> {
  return request(`/api/documents/${encodeURIComponent(documentId)}/restore`, { method: 'POST' }, documentRestoreResultSchema)
}

export function restoreFolder(binPath: string, folderId: string): Promise<RestoreFolderResult> {
  return request(`${binPath}/${encodeURIComponent(folderId)}/restore`, { method: 'POST' }, RestoreSchema)
}

export function purgeFolderNow(binPath: string, folderId: string): Promise<z.infer<typeof PurgeSchema>> {
  return request(`${binPath}/${encodeURIComponent(folderId)}`, { method: 'DELETE' }, PurgeSchema)
}

export async function getDeletedFolderContentPolicy(): Promise<DeletedFolderContentPolicy> {
  return (await request('/api/organization/deleted-folder-content', { method: 'GET' }, PolicySchema)).policy
}

export async function saveDeletedFolderContentPolicy(policy: DeletedFolderContentPolicy): Promise<DeletedFolderContentPolicy> {
  return (
    await request(
      '/api/organization/deleted-folder-content',
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ policy }) },
      PolicySchema
    )
  ).policy
}
