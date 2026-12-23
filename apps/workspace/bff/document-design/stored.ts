import 'server-only'
import type { DesignSystemRow } from '@/lib/db/schema/design-systems'
import { rulesFor, withUsage } from '@/shared/document-design/compiler/language.mjs'
import { DESIGN_FILE, README_FILE, filesInUse, isCompiledPath, type DesignJson, type DesignSource } from './compile'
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

export function folderOfSource(
  id: string,
  { design, readme, files: source }: DesignSource,
  compiled: ReadonlyMap<string, Uint8Array>,
  projectId: string | null,
): DesignFolder {
  const files = new Map<string, Uint8Array>([
    [DESIGN_FILE, Buffer.from(`${JSON.stringify(withUsage(design), null, 2)}\n`)],
    [README_FILE, Buffer.from(rulesFor(design, readme))],
    ...filesInUse(design, source),
    ...compiled,
  ])
  return { ...designFolder(id, files, projectId), words: readme }
}

export function folderOfStored({ row, source, compiled }: StoredSystem): DesignFolder {
  return folderOfSource(row.id, { design: row.design as DesignJson, readme: row.readme, files: source }, compiled, row.projectId)
}

async function folderOf(row: DesignSystemRow | null): Promise<DesignFolder | null> {
  return row ? folderOfStored(await storedSystem(row)) : null
}

export async function projectDesignSystem(scope: { organizationId: string; projectId: string | null }): Promise<DesignFolder | null> {
  return scope.projectId ? folderOf(await findScopedDesignSystemRow(scope.organizationId, scope.projectId)) : null
}

export async function officeDesignSystem(scope: { organizationId: string }): Promise<DesignFolder | null> {
  return folderOf(await findScopedDesignSystemRow(scope.organizationId, null))
}

export async function storedDesignSystemById(organizationId: string, id: string): Promise<DesignFolder | null> {
  return isStoredId(id) ? folderOf(await findDesignSystemRow(organizationId, id)) : null
}
