import 'server-only'
import { contentDigest } from '@/lib/documents/content-digest'
import { EMPTY_PAGE_TEXT } from './page-text'

export const EMPTY_PAGE_HASH = contentDigest(Buffer.from(EMPTY_PAGE_TEXT, 'utf8'))
