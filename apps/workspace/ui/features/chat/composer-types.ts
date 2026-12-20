import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import type { DraftMention } from '@/lib/mentions/mention-text'

export type SubjectShelf = 'project' | 'office_shelf' | 'personal' | 'session'

export const focusShelfOf = (shelf: SubjectShelf | null | undefined): Exclude<SubjectShelf, 'personal'> | null =>
  shelf === 'personal' || !shelf ? null : shelf

export interface ComposerSubject {
  resourceType: 'document'
  resourceId: string
  title?: string | null
  filename?: string | null
  shelf?: SubjectShelf
  versionId?: string | null
  versionState?: DocumentVersionState | null
}

export interface AnswerExcerpt {
  messageId: string
  text: string
}

export interface ComposerExcerpt extends AnswerExcerpt {
  conversationId: string
}

export interface ComposerPrefill {
  text: string
  mentions?: DraftMention[]
  subject?: ComposerSubject
  replace?: boolean
}
