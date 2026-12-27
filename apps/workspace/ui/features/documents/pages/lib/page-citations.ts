import { MAX_QUOTE_CHARACTERS, citationKey, citationOf, writtenCitation, type PageCitation } from '@/lib/text/page-citations'

export { MAX_QUOTE_CHARACTERS, citationKey, writtenCitation, type PageCitation }

export const CITATION = 'citation'
export const NO_CITATION: PageCitation = { label: '', document: null, url: null, page: null, clause: null, quote: null }

const MAX_LABEL_CHARACTERS = 300
const onOneLine = (value: string): string => value.replace(/\s*\n\s*/g, ' ')

/** The citation an element of the page or a piece of Markdown states; null where it names no source. */
export function citationIn(label: string, stated: Readonly<Record<string, unknown>>): PageCitation | null {
  const words = Object.fromEntries(Object.entries(stated).map(([name, value]) => [name, value === null || value === undefined ? null : onOneLine(String(value))]))
  return citationOf(onOneLine(label).slice(0, MAX_LABEL_CHARACTERS), words)
}

export const citationOfElement = ({ attrs: { label, ...stated } }: { attrs: Readonly<Record<string, unknown>> }): PageCitation | null => citationIn(String(label ?? ''), stated)

const HIDES_WHAT_FOLLOWS = /[:\\]$/

/** A colon or a backslash right before `:cite` would make it plain text, so it is written as a character reference. */
export function apartFromCitation(before: string): { text: string; written: string } {
  const last = HIDES_WHAT_FOLLOWS.exec(before)?.[0]
  return last ? { text: before.slice(0, -1), written: last === ':' ? '&#x3A;' : '&#x5C;' } : { text: before, written: '' }
}
