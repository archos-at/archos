import type { ClientMessage } from '@/adapters/api/wire-v2'
import type { DocumentScope } from '@/lib/db/schema/documents'

type UserMessage = Extract<ClientMessage, { message_id: string; text: string }>

export type DocumentFocus = Required<Pick<UserMessage, 'focus_file_name' | 'focus_document_id' | 'focus_shelf'>>

export function documentFocus(document: { id: string; filename: string; scope: DocumentScope }): DocumentFocus {
  return {
    focus_file_name: document.filename,
    focus_document_id: document.id,
    focus_shelf: document.scope === 'personal' ? null : document.scope,
  }
}
