import 'server-only'
import type { DesignSystemRow } from '@/lib/db/schema/design-systems'
import { DESIGN_FILE, README_FILE, filesInUse, isCompiledPath, type DesignJson } from './compile'
import { designFolder, type DesignFolder } from './folder'
import { findDesignSystemRow, findScopedDesignSystemRow, listDesignSystemFiles } from './repository'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface StoredSystem {
  readonly row: DesignSystemRow
  readonly source: Map<string, Uint8Array>
  readonly compiled: Map<string, Uint8Array>
}

export function isStoredId(id: string): boolean {
  return UUID.test(id)
}

export async function storedSystem(row: DesignSystemRow): Promise<StoredSystem> {
  const files = await listDesignSystemFiles(row.organizationId, row.id)
  const source = new Map([...files].filter(([path]) => !isCompiledPath(path)))
  const compiled = new Map([...files].filter(([path]) => isCompiledPath(path)))
  return { row, source, compiled }
}

export function folderOfStored({ row, source, compiled }: StoredSystem): DesignFolder {
  const files = new Map<string, Uint8Array>([
    [DESIGN_FILE, Buffer.from(`${JSON.stringify(row.design, null, 2)}\n`)],
    [README_FILE, Buffer.from(row.readme)],
    ...filesInUse(row.design as DesignJson, source),
    ...compiled,
  ])
  return designFolder(row.id, files, row.projectId)
}

async function folderOf(row: DesignSystemRow | null): Promise<DesignFolder | null> {
  return row ? folderOfStored(await storedSystem(row)) : null
}

export async function projectDesignSystem(scope: {
  organizationId: string
  projectId: string | null
}): Promise<DesignFolder | null> {
  return scope.projectId
    ? folderOf(await findScopedDesignSystemRow(scope.organizationId, scope.projectId))
    : null
}

export async function officeDesignSystem(scope: {
  organizationId: string
}): Promise<DesignFolder | null> {
  return folderOf(await findScopedDesignSystemRow(scope.organizationId, null))
}

export async function storedDesignSystemById(
  organizationId: string,
  id: string
): Promise<DesignFolder | null> {
  return isStoredId(id) ? folderOf(await findDesignSystemRow(organizationId, id)) : null
}
