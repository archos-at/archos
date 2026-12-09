import 'server-only'
import { sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { documents, DOCUMENT_SCOPES, type DocumentScope } from '@/lib/db/schema/documents'
import { files } from '@/lib/files/client'
import type { FilesHomeUsage } from '@/lib/files-contract/types.generated'

export type { DbTransaction } from '@/lib/db/executor'

export interface StorageScopeUsage {
  bytes: number
  documents: number
}

export type StorageUsageByScope = Record<DocumentScope | 'total', StorageScopeUsage>

const SCOPE_OF_HOME: Record<string, DocumentScope> = {
  project: 'project',
  chat: 'session',
  personal: 'personal',
  office: 'office_shelf',
}

export function scopeOfHome(home: string): DocumentScope | null {
  return SCOPE_OF_HOME[home.split('.', 1)[0]] ?? null
}

function isDocumentScope(value: string): value is DocumentScope {
  return (DOCUMENT_SCOPES as readonly string[]).includes(value)
}

async function countDocumentsByScope(organizationId: string): Promise<Map<DocumentScope, number>> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<{ scope: string; documents: string }>(sql`SELECT scope, documents FROM organization_documents_by_scope()`),
  )
  const counted = new Map<DocumentScope, number>()
  for (const row of rows) {
    if (isDocumentScope(row.scope)) counted.set(row.scope, Number(row.documents) || 0)
  }
  return counted
}

function bytesByScope(homes: readonly FilesHomeUsage[]): Map<DocumentScope, number> {
  const bytes = new Map<DocumentScope, number>()
  for (const home of homes) {
    const scope = scopeOfHome(home.home)
    if (scope) bytes.set(scope, (bytes.get(scope) ?? 0) + home.bytes)
  }
  return bytes
}

export async function aggregateStorageUsage(organizationId: string): Promise<StorageUsageByScope> {
  const [stored, counted] = await Promise.all([files.usage(organizationId), countDocumentsByScope(organizationId)])
  const bytes = bytesByScope(stored.homes)
  const usage = Object.fromEntries(
    DOCUMENT_SCOPES.map((scope) => [scope, { bytes: bytes.get(scope) ?? 0, documents: counted.get(scope) ?? 0 }]),
  ) as Record<DocumentScope, StorageScopeUsage>
  const documentsInAll = [...counted.values()].reduce((sum, count) => sum + count, 0)
  return { ...usage, total: { bytes: stored.bytes, documents: documentsInAll } }
}

export async function sumStorageBytes(organizationId: string): Promise<number> {
  return (await files.usage(organizationId)).bytes
}

export async function countDocumentsByOrganization(): Promise<Map<string, number>> {
  const rows = await withPlatformAccess('platform storage: how many documents every organization keeps', () =>
    getDb()
      .select({ organizationId: documents.organizationId, documents: sql<string>`count(*)::bigint` })
      .from(documents)
      .groupBy(documents.organizationId),
  )
  return new Map(rows.map((row) => [row.organizationId, Number(row.documents) || 0]))
}
