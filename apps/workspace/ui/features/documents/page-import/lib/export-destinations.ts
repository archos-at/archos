import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { exportIdIn, exportedFilename, exportedName, nameKey } from './exported-name'
import { pathKey, type ExportedFile, type ExportedPage, type PageExport } from './page-export'

export type Destination =
  | { readonly kind: 'page'; readonly page: ExportedPage }
  | { readonly kind: 'file'; readonly file: ExportedFile }
  | { readonly kind: 'web'; readonly url: string }
  | { readonly kind: 'here' }
  | { readonly kind: 'gone'; readonly name: string }

export type FindDestination = (written: string, directory: readonly string[]) => Destination

const WEB = /^(?:https?:\/\/|mailto:|tel:)/i
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const IN_PAGE = /^(?:about:blank)?#/i
const PAGE_HOST = /^https?:\/\/(?:[a-z0-9-]+\.)?notion\.(?:so|site|com)\//i
const PAGE_HOME = 'https://www.notion.so/'

export const pageOnTheWeb = (id: string): string => `${PAGE_HOME}${id}`

function decoded(written: string): string {
  try {
    return decodeURIComponent(written)
  } catch {
    return written
  }
}

function joined(directory: readonly string[], path: string): string[] | null {
  const segments = [...directory]
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment !== '..') segments.push(segment)
    else if (segments.pop() === undefined) return null
  }
  return segments
}

const cleanPath = (segments: readonly string[]): string =>
  segments.map((segment, at) => (at < segments.length - 1 ? exportedName(segment).title : exportedFilename(segment).title + exportedFilename(segment).extension)).map(nameKey).join('/')

function pageIdIn(target: string): string | null {
  const last = decoded(target.split(/[?#]/)[0] as string).split('/').pop() ?? ''
  const { stem, extension } = exportedFilename(last)
  return ['', '.md', '.csv'].includes(extension) ? exportIdIn(stem) : null
}

/** Whether a value reads as the path of a file in the export, not as words with a slash in them. */
export function readsAsFilePath(value: string): boolean {
  const path = decoded(value.trim())
  return path.includes('/') && (exportIdIn(path) !== null || mimeTypeForFileName(path) !== '')
}

type Found = Extract<Destination, { kind: 'page' | 'file' }>

export function destinationsOf(exported: PageExport): FindDestination {
  const byPath = new Map<string, Found>()
  const byId = new Map<string, Found>()
  const byCleanPath = new Map<string, Found | null>()
  const remember = (key: string, found: Found) => {
    byPath.set(key, found)
    const clean = cleanPath(key.split('/'))
    byCleanPath.set(clean, byCleanPath.has(clean) ? null : found)
  }
  for (const page of exported.pages) {
    remember(page.key, { kind: 'page', page })
    if (page.id) byId.set(page.id, { kind: 'page', page })
  }
  for (const file of exported.files) remember(file.key, { kind: 'file', file })
  for (const [alias, key] of exported.aliases) {
    const found = byPath.get(key)
    if (found) byPath.set(alias, found)
  }

  const inExport = (path: string, directory: readonly string[]): Found | null => {
    const segments = joined(directory, decoded(path))
    if (!segments || segments.length === 0) return null
    return byPath.get(pathKey(segments)) ?? byCleanPath.get(cleanPath(segments)) ?? null
  }

  return (written, directory) => {
    const target = written.trim()
    if (target === '' || IN_PAGE.test(target)) return { kind: 'here' }
    const id = pageIdIn(target)
    if (WEB.test(target)) return (PAGE_HOST.test(target) && id && byId.get(id)) || { kind: 'web', url: target }
    if (!SCHEME.test(target)) {
      const found = inExport(target, directory) ?? inExport(target.split('#')[0] as string, directory) ?? (id && byId.get(id))
      if (found) return found
      if (id) return { kind: 'web', url: pageOnTheWeb(id) }
    }
    const last = decoded(target).split('/').pop() ?? target
    return { kind: 'gone', name: last }
  }
}
