import type { UnzipFileInfo } from 'fflate'
import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { unzipNamed } from '@/shared/utils/unzip-named'
import { stampRelativePath } from '../../lib/dropped-entries'
import { MAX_ZIP_ENTRIES, MAX_ZIP_UNPACKED_BYTES, admission, isJunk, safeSegments, type Admission } from '../../lib/zip-admission'
import { isZipArchive } from '../../lib/zip-types'
import { archiveKind, isExportedPageName, partsAmong, type OtherExportFormat } from './archive-kind'

export interface ExportEntry {
  readonly segments: readonly string[]
  readonly file: File
}

/** The dropped files an export came in, each with the files it is when it goes up without the import. */
export type TakenFiles = ReadonlyMap<File, readonly File[]>

export type ExportRefusal = 'tooManyFiles' | 'tooLarge' | 'unreadable'

export type PageExportReading =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly reason: ExportRefusal }
  | { readonly kind: 'otherFormat'; readonly format: OtherExportFormat; readonly taken: TakenFiles }
  | { readonly kind: 'export'; readonly entries: readonly ExportEntry[]; readonly taken: TakenFiles }

class ExportRefused extends Error {
  constructor(readonly reason: ExportRefusal) {
    super(reason)
  }
}

const NONE: PageExportReading = { kind: 'none' }
const lastOf = (segments: readonly string[]): string => segments[segments.length - 1] ?? ''
const bytesOf = async (file: File): Promise<Uint8Array> => new Uint8Array(await file.arrayBuffer())
const droppedSegments = (file: File): string[] => safeSegments(file.webkitRelativePath || file.name) ?? [file.name]

function filenamesIn(zip: Uint8Array): string[] {
  const names: string[] = []
  unzipNamed(zip, ({ name }) => {
    const segments = name.endsWith('/') ? null : safeSegments(name)
    if (segments && segments.length > 0 && !isJunk(segments)) names.push(lastOf(segments))
    return false
  })
  return names
}

function unpack(zip: Uint8Array, gate: Admission): ExportEntry[] {
  let members
  try {
    members = unzipNamed(zip, (info: UnzipFileInfo) => gate.admit(info))
  } catch {
    throw new ExportRefused('unreadable')
  }
  if (gate.entries() > MAX_ZIP_ENTRIES) throw new ExportRefused('tooManyFiles')
  if (gate.unpackedBytes() > MAX_ZIP_UNPACKED_BYTES) throw new ExportRefused('tooLarge')
  return members.map(({ name, bytes }) => {
    const segments = safeSegments(name) ?? []
    const filename = lastOf(segments)
    return { segments, file: new File([bytes as BlobPart], filename, { type: mimeTypeForFileName(filename) }) }
  })
}

async function withPartsOpened(entries: readonly ExportEntry[], gate: Admission, { admitted }: { admitted: boolean }): Promise<ExportEntry[]> {
  const parts = partsAmong(entries.map(({ file }) => file.name))
  const opened: ExportEntry[] = []
  for (const entry of entries) {
    if (!parts.has(entry.file.name)) {
      opened.push(entry)
      continue
    }
    if (admitted) gate.release(entry.file.size)
    opened.push(...unpack(await bytesOf(entry.file), gate))
  }
  return opened
}

const holdsPages = (entries: readonly ExportEntry[]): boolean => entries.some(({ file }) => /\.(?:md|csv)$/i.test(file.name))

const openedIn = (zip: File, entries: readonly ExportEntry[]): File[] =>
  entries.map(({ segments, file }) => stampRelativePath(file, [zip.name.replace(/\.zip$/i, ''), ...segments].join('/')))

type ZipReading = { asFiles: readonly File[] } & ({ format: OtherExportFormat } | { entries: ExportEntry[] })

async function readZip(zip: File, gate: Admission): Promise<ZipReading | null> {
  const bytes = await bytesOf(zip)
  let kind
  try {
    kind = archiveKind(zip.name, filenamesIn(bytes))
  } catch {
    return null
  }
  if (kind === null) return null
  if (kind === 'HTML' || kind === 'PDF') return { format: kind, asFiles: [zip] }
  const entries = await withPartsOpened(unpack(bytes, gate), gate, { admitted: true })
  const asFiles = kind === 'parts' ? openedIn(zip, entries) : [zip]
  const found = archiveKind(zip.name, entries.map(({ file }) => file.name))
  if (found === 'HTML' || found === 'PDF') return { format: found, asFiles }
  return holdsPages(entries) ? { entries, asFiles } : null
}

async function readLoose(files: readonly File[], gate: Admission): Promise<{ entries: ExportEntry[]; taken: File[] }> {
  const entries: ExportEntry[] = []
  const taken: File[] = []
  const dropped = new Map<string, File[]>()
  for (const file of files) {
    const segments = droppedSegments(file)
    const root = segments.length > 1 ? (segments[0] as string) : ''
    dropped.set(root, [...(dropped.get(root) ?? []), file])
  }
  for (const [root, held] of dropped) {
    const exported = root === '' ? held.filter(({ name }) => isExportedPageName(name)) : held
    const names = exported.map(({ name }) => name)
    if (!names.some(isExportedPageName) && partsAmong(names).size === 0) continue
    const own = exported.map((file) => ({ segments: droppedSegments(file), file })).filter(({ segments }) => !isJunk(segments))
    const opened = await withPartsOpened(own, gate, { admitted: false })
    if (!holdsPages(opened)) continue
    entries.push(...opened)
    taken.push(...exported)
  }
  return { entries, taken }
}

/** Reads a drop as an exported set of pages; `none` leaves it to the ordinary upload. */
export async function readPageExport(files: readonly File[]): Promise<PageExportReading> {
  const gate = admission()
  try {
    const loose = await readLoose(files.filter((file) => !isZipArchive(file) || (file.webkitRelativePath ?? '').includes('/')), gate)
    const entries = [...loose.entries]
    const taken = new Map<File, readonly File[]>(loose.taken.map((file) => [file, [file]]))
    const others = new Map<File, readonly File[]>()
    let format: OtherExportFormat | null = null
    for (const zip of files.filter((file) => isZipArchive(file) && !taken.has(file))) {
      const read = await readZip(zip, gate)
      if (!read) continue
      if ('format' in read) {
        format ??= read.format
        others.set(zip, read.asFiles)
        continue
      }
      entries.push(...read.entries)
      taken.set(zip, read.asFiles)
    }
    if (entries.length > 0) return { kind: 'export', entries, taken }
    return format ? { kind: 'otherFormat', format, taken: others } : NONE
  } catch (error) {
    if (error instanceof ExportRefused) return { kind: 'refused', reason: error.reason }
    throw error
  }
}
