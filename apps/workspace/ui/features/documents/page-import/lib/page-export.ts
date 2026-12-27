import { FOLDER_NAME_MAX_LENGTH, FOLDER_PATH_MAX_DEPTH, folderMatchKey, normalizeFolderName, validateFolderName } from '@/lib/projects/folders'
import { MAX_PAGE_TITLE } from '@/lib/pages/page-limits'
import { parseDelimited } from '@/lib/text/delimited'
import { exportedFilename, exportedName, nameKey, type ExportedFilename } from './exported-name'
import type { ExportEntry } from './read-page-export'
import { titledText } from './titled-text'

export interface ExportedTable {
  readonly headers: readonly string[]
  readonly rows: readonly (readonly string[])[]
}

interface Placed {
  readonly key: string
  readonly directory: readonly string[]
  readonly folder: string
}

export interface ExportedPage extends Placed {
  readonly id: string | null
  readonly title: string
  readonly text: string
  readonly table: ExportedTable | null
  readonly file: File
  readonly parent: string | null
}

export interface ExportedFile extends Placed {
  readonly name: string
  readonly file: File
}

export interface PageExport {
  readonly pages: readonly ExportedPage[]
  readonly files: readonly ExportedFile[]
  readonly aliases: ReadonlyMap<string, string>
}

interface Read {
  readonly key: string
  readonly directory: readonly string[]
  readonly named: ExportedFilename
  readonly file: File
  readonly isPage: boolean
  readonly title: string
  readonly text: string
  readonly table: ExportedTable | null
}

export const pathKey = (segments: readonly string[]): string => segments.join('/').normalize('NFC')

const directoryKeyOf = ({ directory, named }: Pick<Read, 'directory' | 'named'>): string => pathKey([...directory, named.stem])

function directoriesIn(entries: readonly ExportEntry[]): Map<string, readonly string[]> {
  const directories = new Map<string, readonly string[]>()
  for (const { segments } of entries) {
    for (let depth = 1; depth < segments.length; depth += 1) directories.set(pathKey(segments.slice(0, depth)), segments.slice(0, depth))
  }
  return directories
}

function wrapperDepth(entries: readonly ExportEntry[]): number {
  const [first] = entries
  if (!first) return 0
  let depth = 0
  while (
    entries.every(({ segments }) => segments.length > depth + 1 && segments[depth] === first.segments[depth]) &&
    exportedName(first.segments[depth] as string).id === null
  ) {
    depth += 1
  }
  return depth
}

async function readTable(file: File): Promise<ExportedTable> {
  const text = (await file.text()).replace(/\r\n?/g, '\n')
  const filled = parseDelimited(text, { delimiter: ',', maxRows: Infinity }).rows.filter((row) => row.some((cell) => cell !== ''))
  const [headers = [], ...rows] = filled
  return { headers, rows }
}

async function readEntries(entries: readonly ExportEntry[]): Promise<{ read: Read[]; aliases: Map<string, string> }> {
  const directories = directoriesIn(entries)
  const namesOf = entries.map((entry) => ({ entry, named: exportedFilename(entry.segments[entry.segments.length - 1] ?? '') }))
  const idsAreWritten = namesOf.some(({ named }) => named.extension === '.md' && named.id !== null)
  const wholeTables = new Map(namesOf.filter(({ named }) => named.allRows).map(({ entry, named }) => [pathKey([...entry.segments.slice(0, -1), named.stem]), pathKey(entry.segments)]))
  const aliases = new Map<string, string>()
  const read: Read[] = []
  const seen = new Set<string>()
  for (const { entry, named } of namesOf) {
    const directory = entry.segments.slice(0, -1)
    const key = pathKey(entry.segments)
    if (seen.has(key)) continue
    seen.add(key)
    const owns = directories.has(pathKey([...directory, named.stem]))
    const whole = named.extension === '.csv' ? wholeTables.get(pathKey([...directory, named.stem])) : undefined
    if (whole !== undefined && whole !== key) {
      aliases.set(key, whole)
      continue
    }
    const isText = named.extension === '.md' && (named.id !== null || owns || !idsAreWritten)
    const isTable = named.extension === '.csv' && (named.id !== null || owns || named.allRows)
    const { title, text } = isText ? titledText(await entry.file.text(), named.title) : { title: named.title, text: '' }
    const table = isTable ? await readTable(entry.file) : null
    read.push({ key, directory, named, file: entry.file, isPage: isText || isTable, title: title.slice(0, MAX_PAGE_TITLE).trim(), text, table })
  }
  return { read, aliases }
}

const mentions = (text: string, directory: readonly string[]): boolean => {
  const last = directory[directory.length - 1] ?? ''
  return text.includes(`${encodeURI(last)}/`) || text.includes(`${encodeURIComponent(last)}/`) || text.includes(`${last}/`)
}

function ownersOf(directories: ReadonlyMap<string, readonly string[]>, pages: readonly Read[]): Map<string, Read> {
  const owners = new Map<string, Read>()
  const exact = new Map([...pages].reverse().map((page) => [directoryKeyOf(page), page]))
  for (const [key, directory] of directories) {
    const same = exact.get(key)
    if (same) {
      owners.set(key, same)
      continue
    }
    const { title, id } = exportedName(directory[directory.length - 1] ?? '')
    const beside = pathKey(directory.slice(0, -1))
    const candidates = pages.filter(
      (page) =>
        pathKey(page.directory) === beside &&
        nameKey(page.named.title) === nameKey(title) &&
        (id === null || page.named.id === null || page.named.id === id) &&
        !directories.has(directoryKeyOf(page))
    )
    const owner = candidates.find((page) => mentions(page.text, directory)) ?? candidates[0]
    if (owner) owners.set(key, owner)
  }
  return owners
}

function folderNamed(wanted: string, taken: Set<string>): string {
  const base = normalizeFolderName(wanted).slice(0, FOLDER_NAME_MAX_LENGTH - 4).trim()
  const usable = validateFolderName(base).ok ? base : `${base || 'Page'}_`
  let name = usable
  for (let count = 2; taken.has(folderMatchKey(name)); count += 1) name = `${usable} ${count}`
  taken.add(folderMatchKey(name))
  return name
}

function cleanFolders(directories: ReadonlyMap<string, readonly string[]>, owners: ReadonlyMap<string, Read>, skipped: number, deepest: number): Map<string, string> {
  const folders = new Map<string, string>([['', '']])
  const taken = new Map<string, Set<string>>()
  const topDown = [...directories].sort(([, one], [, other]) => one.length - other.length)
  for (const [key, directory] of topDown) {
    if (directory.length <= skipped) {
      folders.set(key, '')
      continue
    }
    const above = folders.get(pathKey(directory.slice(0, -1))) ?? ''
    if (above !== '' && above.split('/').length >= deepest) {
      folders.set(key, above)
      continue
    }
    const last = directory[directory.length - 1] ?? ''
    const beside = taken.get(above) ?? new Set<string>()
    taken.set(above, beside)
    const name = folderNamed(owners.get(key)?.title || exportedName(last).title || last, beside)
    folders.set(key, deepest <= 0 ? '' : above === '' ? name : `${above}/${name}`)
  }
  return folders
}

export async function pageExportOf(entries: readonly ExportEntry[], { targetDepth = 0 }: { targetDepth?: number } = {}): Promise<PageExport> {
  const { read, aliases } = await readEntries(entries)
  const pages = read.filter(({ isPage }) => isPage)
  const directories = directoriesIn(entries)
  const owners = ownersOf(directories, pages)
  const folders = cleanFolders(directories, owners, wrapperDepth(entries), FOLDER_PATH_MAX_DEPTH - targetDepth)
  const parentOf = ({ key, directory }: Read): string | null => {
    for (let depth = directory.length; depth > 0; depth -= 1) {
      const owner = owners.get(pathKey(directory.slice(0, depth)))
      if (owner && owner.key !== key) return owner.key
    }
    return null
  }
  const placed = (entry: Read): Placed => ({ key: entry.key, directory: entry.directory, folder: folders.get(pathKey(entry.directory)) ?? '' })
  return {
    aliases,
    pages: pages
      .map((page) => ({ ...placed(page), id: page.named.id, title: page.title, text: page.text, table: page.table, file: page.file, parent: parentOf(page) }))
      .sort((one, other) => one.directory.length - other.directory.length),
    files: read.filter(({ isPage }) => !isPage).map((entry) => ({ ...placed(entry), name: entry.file.name, file: entry.file })),
  }
}
