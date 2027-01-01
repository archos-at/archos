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
  /** Came back by itself: it takes its place in this chat's message box and leaves the focus where it is. */
  returnedTo?: string
  /** The person pressed for its return, so the focus goes with it. */
  byPress?: true
  /** Submitted by the composer itself, under its own rules; a text it may not send stays in it. */
  send?: boolean
  /** It speaks of files that arrive with it, so it is not sent once one of them failed. */
  aboutFiles?: boolean
}
