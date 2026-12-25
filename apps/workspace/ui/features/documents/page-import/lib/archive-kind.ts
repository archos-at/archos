import { isZipArchive } from '../../lib/zip-types'
import { exportedFilename } from './exported-name'

export type OtherExportFormat = 'HTML' | 'PDF'
export type ArchiveKind = 'pages' | 'parts' | OtherExportFormat | null

const EXPORT_PART = /^ExportBlock-.*\.zip$/i
const NUMBERED_PART = /(?:^|[-_ ])Part-\d+\.zip$/i
const DOWNLOAD_NAME = /(?:^|_)Export(?:Block)?-[0-9a-f]{8}-[0-9a-f-]{27}/i
const PAGE_EXTENSIONS = ['.md', '.csv']

export function partsAmong(filenames: readonly string[]): ReadonlySet<string> {
  const onlyArchives = filenames.every((name) => isZipArchive({ name }))
  return new Set(filenames.filter((filename) => EXPORT_PART.test(filename) || (onlyArchives && NUMBERED_PART.test(filename))))
}

export const isExportedPageName = (filename: string): boolean => {
  const { id, extension } = exportedFilename(filename)
  return id !== null && PAGE_EXTENSIONS.includes(extension)
}

export const mayHoldPageExport = (files: readonly File[]): boolean => files.some((file) => isZipArchive(file) || isExportedPageName(file.name))

const holds = (filenames: readonly string[], extension: string): boolean =>
  filenames.some((filename) => {
    const name = exportedFilename(filename)
    return name.id !== null && name.extension === extension
  })

export function archiveKind(archiveName: string, filenames: readonly string[]): ArchiveKind {
  if (filenames.some(isExportedPageName)) return 'pages'
  if (DOWNLOAD_NAME.test(archiveName) && filenames.some((filename) => /\.md$/i.test(filename))) return 'pages'
  if (partsAmong(filenames).size > 0) return 'parts'
  if (holds(filenames, '.html')) return 'HTML'
  return holds(filenames, '.pdf') ? 'PDF' : null
}
