import type { DocumentAnnotationReplyRow, DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'

/** A mark set on a page here, not on a model's view and not brought in by a BCF file. */
export const onAPage = (): Pick<
  DocumentAnnotationRow,
  'anchor' | 'sourceTopicGuid' | 'importId' | 'sourceAuthor' | 'sourceDate' | 'sourceWords' | 'answerMessageId'
> => ({
  anchor: 'page',
  sourceTopicGuid: null,
  importId: null,
  sourceAuthor: null,
  sourceDate: null,
  sourceWords: null,
  answerMessageId: null,
})

/** A reply written here, not brought in by a BCF file. */
export const writtenHere = (): Pick<
  DocumentAnnotationReplyRow,
  'sourceCommentGuid' | 'importId' | 'importedBy' | 'sourceAuthor' | 'sourceDate'
> => ({ sourceCommentGuid: null, importId: null, importedBy: null, sourceAuthor: null, sourceDate: null })
