import { PAGE_EXTENSION } from '@/lib/pages/page-document'
import { MAX_PAGE_CHARACTERS } from '@/lib/pages/page-wire'
import { screenUploadName, type NameMatch } from '@/lib/upload-screening/name-screen'
import type { UploadScreeningPolicy } from '@/lib/upload-screening/policy'
import type { UploadRefusal } from '../../validation'
import { fitsInAPage } from './export-table'
import type { ExportedFile, ExportedPage, PageExport } from './page-export'

export const MAX_SOURCE_CHARACTERS = MAX_PAGE_CHARACTERS - 50_000

export interface ScreenedName {
  readonly key: string
  readonly path: string
  readonly matches: readonly NameMatch[]
}

export interface RefusedFile {
  readonly key: string
  readonly path: string
  readonly refusal: UploadRefusal
}

export interface PageImportPlan {
  readonly pages: readonly ExportedPage[]
  readonly files: readonly ExportedFile[]
  readonly exported: PageExport
  readonly wholeFileOf: ReadonlyMap<string, string>
  readonly screened: readonly ScreenedName[]
  readonly refused: readonly RefusedFile[]
}

export interface PageImportPlanInput {
  readonly exported: PageExport
  readonly policy: UploadScreeningPolicy
  readonly targetPath: string | null
  readonly refusalOf: (file: File) => UploadRefusal | null
}

export const pathOf = (folder: string, name: string): string => (folder === '' ? name : `${folder}/${name}`)

const isOverlong = ({ table, text }: ExportedPage): boolean => (table ? !fitsInAPage(table) : text.length > MAX_SOURCE_CHARACTERS)

function wholeFile(page: ExportedPage, exported: PageExport): ExportedFile {
  const name = `${page.title.replace(/[\\/]/g, ' ')}${page.table ? '.csv' : '.txt'}`
  const folder = exported.pages.find(({ parent }) => parent === page.key)?.folder ?? page.folder
  return { key: `${page.key}/${name}`, directory: page.directory, folder, name, file: new File([page.file], name, { type: page.table ? 'text/csv' : 'text/plain' }) }
}

export function withAncestors(folders: readonly string[]): string[] {
  const all = new Set<string>()
  for (const folder of folders) {
    const segments = folder.split('/').filter(Boolean)
    segments.forEach((_, at) => all.add(segments.slice(0, at + 1).join('/')))
  }
  return [...all].sort((one, other) => one.split('/').length - other.split('/').length)
}

export function planPageImport({ exported, policy, targetPath, refusalOf }: PageImportPlanInput): PageImportPlan {
  const whole = exported.pages.filter(isOverlong).map((page) => ({ page, file: wholeFile(page, exported) }))
  const offered = [...exported.files, ...whole.map(({ file }) => file)]
  const refused = offered.flatMap((file): RefusedFile[] => {
    const refusal = refusalOf(file.file)
    return refusal ? [{ key: file.key, path: pathOf(file.folder, file.name), refusal }] : []
  })
  const files = offered.filter(({ key }) => !refused.some((file) => file.key === key))
  const named = [
    ...exported.pages.map(({ key, folder, title }) => ({ key, folder, filename: `${title}${PAGE_EXTENSION}`, path: pathOf(folder, title) })),
    ...files.map(({ key, folder, name }) => ({ key, folder, filename: name, path: pathOf(folder, name) })),
  ]
  const screened = named.flatMap(({ key, folder, filename, path }): ScreenedName[] => {
    const folderPath = [targetPath, folder].filter(Boolean).join('/') || null
    const { blocked, matches } = screenUploadName(policy, { filename, originPath: pathOf(folder, filename), folderPath })
    return blocked ? [{ key, path, matches }] : []
  })
  return {
    exported,
    pages: exported.pages,
    files,
    wholeFileOf: new Map(whole.map(({ page, file }) => [page.key, file.key])),
    screened,
    refused,
  }
}
