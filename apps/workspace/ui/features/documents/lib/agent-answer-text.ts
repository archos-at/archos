import { MAX_ANNOTATION_BODY } from '@/lib/annotations/types'
import { stripDirectives } from '@/lib/text/answer-directives'
import { withoutMarks } from '@/lib/text/markdown-words'

const CARD_MARKER = /[ \t]*\[\[card:[0-9]+\]\][ \t]*\n?/g

export const answerMarkdown = (text: string): string => text.replace(CARD_MARKER, '').trim()

export function answerAsBody(text: string): string {
  const plain = withoutMarks(stripDirectives(answerMarkdown(text))).trim()
  return plain.length <= MAX_ANNOTATION_BODY ? plain : `${plain.slice(0, MAX_ANNOTATION_BODY - 1).trimEnd()}…`
}
