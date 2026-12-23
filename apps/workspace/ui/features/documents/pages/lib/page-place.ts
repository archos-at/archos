import { documentHitHref } from '@/features/search/found-documents'
import type { SearchShelf } from '@/lib/search/search-wire'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'

export { conversationHref } from '../../lib/conversation-href'
export { withDocumentLocus as hrefAtPassage } from '../../lib/document-locus'

type Place = Pick<PageView, 'scope' | 'projectId'>

export const hrefOfDocument = ({ scope, projectId }: Place, documentId: string): string =>
  documentHitHref({ id: documentId, shelf: scope as SearchShelf, projectId })

export const shelfOfPage = ({ scope, projectId }: Place): Pick<CreatePageRequest, 'projectId'> =>
  (projectId ? { projectId } : { scope }) as Pick<CreatePageRequest, 'projectId'>

const UNTITLED = /^(?:Unbenannte Seite|Untitled page)(?: \d+| \(\d+\))?$/

export const isUntitled = (title: string): boolean => UNTITLED.test(title)
