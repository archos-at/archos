import { findMarkedQuery, type MentionQuery } from '@/lib/mentions/mention-text'

export const findDocumentReferenceQuery = (text: string, caret: number): MentionQuery | null => findMarkedQuery(text, caret, '#')

export function insertDocumentReference(text: string, range: MentionQuery, name: string): { text: string; caret: number } {
  const rest = text.slice(range.end)
  const token = `„${name}“${rest.startsWith(' ') ? '' : ' '}`
  return { text: `${text.slice(0, range.start)}${token}${rest}`, caret: range.start + token.length }
}
