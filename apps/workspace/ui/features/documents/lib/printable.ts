import { isPagePicture, isRenditionSource, mediaTypeOf } from '@/lib/documents/preview-types'
import { isPageFile, type ListedDocument } from '../document-kind'

export type PrintableDocument = ListedDocument & { contentType?: string | null; filename: string; status?: string | null }

const HELD = 'quarantined'

const isPdf = ({ contentType, filename }: PrintableDocument): boolean =>
  mediaTypeOf(contentType) === 'application/pdf' || (!contentType && /\.pdf$/i.test(filename.trim()))

export const isPrintable = (file: PrintableDocument): boolean =>
  file.status !== HELD && (isPageFile(file) || isPdf(file) || isPagePicture(file.contentType) || isRenditionSource(file))
