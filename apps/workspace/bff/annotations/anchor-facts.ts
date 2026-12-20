import type { DocumentAnnotationReplyRow, DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'

/** A mark set on a page here, not on a model's view or a text's passage and not brought in by a BCF file. */
export const onAPage = (): Pick<
  DocumentAnnotationRow,
  | 'anchor'
  | 'passageExact'
  | 'passagePrefix'
  | 'passageSuffix'
  | 'sourceTopicGuid'
  | 'importId'
  | 'sourceAuthor'
  | 'sourceDate'
  | 'sourceWords'
  | 'answerMessageId'
> => ({
  anchor: 'page',
  passageExact: null,
  passagePrefix: null,
  passageSuffix: null,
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
