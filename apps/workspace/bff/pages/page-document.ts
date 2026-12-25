import type { NamedDocument } from '@/lib/documents/display-name'

const MARKDOWN_TYPE = /^\s*text\/(?:x-)?markdown\s*(?:;|$)/i
const NO_TYPE = /^\s*(?:application\/octet-stream\s*)?(?:;|$)/i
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
  const type = document.contentType ?? ''
  return MARKDOWN_TYPE.test(type) || (NO_TYPE.test(type) && MARKDOWN_NAME.test(document.filename))
}
