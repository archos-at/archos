import 'server-only'
import { ApiError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentFocus } from '@/lib/turns/document-focus'
import type { HeadlessUserMessage } from '@/lib/turns/headless-turn'
import { PRODUCT_NAME } from '@/lib/brand'
import type { AskFocus } from './ask-wire'

export type FocusedDocument = Pick<Document, 'id' | 'filename' | 'scope' | 'projectId' | 'conversationId'>

export interface FocusThread {
  conversationId: string
  projectId: string | null
  personal: boolean
}

export type FocusFields = Pick<
  HeadlessUserMessage,
  'focus_file_name' | 'focus_document_id' | 'focus_shelf' | 'focus_region'
>

export const FOCUS_REGION_FIELD = 'user_message.focus_region.points'

export async function findFocusedDocument(session: AuthorizedSession, documentId: string): Promise<FocusedDocument> {
  try {
    return await getAccessibleDocument(session, documentId, 'read')
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      throw new NotFoundError('No document you may read has that id. Find it with document-list or document-search.')
    }
    throw error
  }
}

export const projectOfFocus = (document: FocusedDocument | null): string | undefined =>
  document?.scope === 'project' ? (document.projectId ?? undefined) : undefined

function misfit(document: FocusedDocument, thread: FocusThread): string | null {
  switch (document.scope) {
    case 'project':
      return document.projectId === thread.projectId
        ? null
        : 'The document lies in another project than the conversation. Pass its project as projectId, or leave ' +
            'out projectId and conversationId to ask in its project.'
    case 'office_shelf':
      return null
    case 'personal':
      return thread.projectId === null && thread.personal
        ? null
        : 'A document on your own shelf can be asked about only in a conversation on your personal side, outside ' +
            'any project: leave out projectId and personal.'
    case 'session':
      return document.conversationId === thread.conversationId
        ? null
        : 'That document was attached to another conversation, and ' + PRODUCT_NAME + ' reads it only there.'
  }
}

export function requireFocusFits(document: FocusedDocument, thread: FocusThread): void {
  const reason = misfit(document, thread)
  if (reason) throw new ConflictError(reason, { reason: 'agent-ask-focus-elsewhere' })
}

const shelfOf = (scope: FocusedDocument['scope']): FocusFields['focus_shelf'] =>
  scope === 'office_shelf' || scope === 'session' || scope === 'project' ? scope : null

export function focusFields(document: FocusedDocument, focus: AskFocus): FocusFields {
  const region = focus.region
  return {
    ...documentFocus(document),
    focus_shelf: shelfOf(document.scope),
    ...(region ? { focus_region: { page: region.page, points: region.points, annotation_id: null } } : {}),
  }
}
