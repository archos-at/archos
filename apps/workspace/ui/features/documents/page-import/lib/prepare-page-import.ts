import { loadUploadScreeningPolicy } from '@/adapters/api/upload-screening-policy'
import type { UploadRefusal } from '../../validation'
import type { OtherExportFormat } from './archive-kind'
import { pageExportOf } from './page-export'
import { planPageImport, type PageImportPlan } from './page-import-plan'
import { readPageExport, type ExportRefusal, type TakenFiles } from './read-page-export'

export type PreparedImport =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly reason: ExportRefusal }
  | { readonly kind: 'otherFormat'; readonly format: OtherExportFormat; readonly taken: TakenFiles }
  | { readonly kind: 'plan'; readonly plan: PageImportPlan; readonly taken: TakenFiles }

export interface ImportTarget {
  readonly projectId: string | null
  readonly path: string | null
  readonly refusalOf: (file: File) => UploadRefusal | null
}

export async function preparePageImport(files: readonly File[], { projectId, path, refusalOf }: ImportTarget): Promise<PreparedImport> {
  const reading = await readPageExport(files)
  if (reading.kind !== 'export') return reading
  const [exported, policy] = await Promise.all([
    pageExportOf(reading.entries, { targetDepth: path ? path.split('/').length : 0 }),
    loadUploadScreeningPolicy(projectId),
  ])
  if (exported.pages.length === 0) return { kind: 'none' }
  return { kind: 'plan', plan: planPageImport({ exported, policy, targetPath: path, refusalOf }), taken: reading.taken }
}
