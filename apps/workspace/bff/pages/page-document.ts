import { mediaTypeOf } from '@/lib/documents/preview-types'
import type { NamedDocument } from '@/lib/documents/display-name'

const MARKDOWN_TYPES: ReadonlySet<string> = new Set(['text/markdown', 'text/x-markdown'])
const MARKDOWN_NAME = /\.(?:md|markdown)$/i

export const PAGE_EXTENSION = '.md'
export const PAGE_CONTENT_TYPE = 'text/markdown'

export interface PageFacts extends NamedDocument {
  contentType?: string | null
  authoredBy?: string | null
  scope?: string | null
}

export function isPage(document: PageFacts): boolean {
  if ((document.authoredBy ?? 'user') !== 'user' || document.scope === 'session') return false
  const type = mediaTypeOf(document.contentType ?? '')
  return MARKDOWN_TYPES.has(type) || ((type === '' || type === 'application/octet-stream') && MARKDOWN_NAME.test(document.filename))
}

