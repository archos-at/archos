import { isIfcFilename } from '../bim/types'
import {
  isHtmlViewSource,
  isInlinePreviewable,
  isPagePicture,
  isRenditionSource,
  mediaTypeOf,
  storedContentType,
  TEXT_PREVIEW_CONTENT_TYPES,
} from './preview-types'

type StoredFile = { contentType?: string | null; filename?: string | null }

export type FileSurface =
  | { kind: 'pages'; converted: boolean; picture: boolean }
  | { kind: 'model' | 'text' | 'web' | 'picture' | 'none' }

const TEXT_TYPES = new Set<string>(TEXT_PREVIEW_CONTENT_TYPES)

const typeOf = (file: StoredFile): string =>
  mediaTypeOf(storedContentType({ name: file.filename ?? '', type: file.contentType ?? '' }))

const isPdf = (file: StoredFile): boolean =>
  typeOf(file) === 'application/pdf' || (file.filename?.trim().toLowerCase().endsWith('.pdf') ?? false)

export function surfaceOf(file: StoredFile): FileSurface {
  if (isIfcFilename(file.filename ?? '')) return { kind: 'model' }
  if (isRenditionSource(file)) return { kind: 'pages', converted: true, picture: false }
  if (isHtmlViewSource(file)) return { kind: 'web' }
  if (TEXT_TYPES.has(typeOf(file))) return { kind: 'text' }
  if (isPdf(file)) return { kind: 'pages', converted: false, picture: false }
  if (isPagePicture(typeOf(file))) return { kind: 'pages', converted: false, picture: true }
  if (isInlinePreviewable(typeOf(file))) return { kind: 'picture' }
  return { kind: 'none' }
}

export const hasPages = (file: StoredFile): boolean => surfaceOf(file).kind === 'pages'
