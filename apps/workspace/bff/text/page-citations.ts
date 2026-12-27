import { outsideCode } from './outside-code'

export const CITE_DIRECTIVE = 'cite'
export const MAX_QUOTE_CHARACTERS = 600

export interface PageCitation {
  readonly label: string
  /** What passage-read takes as `document`: an id, or a file name of the base knowledge. */
  readonly document: string | null
  readonly url: string | null
  readonly page: number | null
  readonly clause: string | null
  readonly quote: string | null
}

const LABEL = String.raw`((?:\\.|\[(?:\\.|[^[\]\\\n]){0,200}\]|[^[\]\\\n]){1,300})`
const ATTRIBUTES = String.raw`((?:"[^"\n]*"|'[^'\n]*'|[^"'}\n])*)`
const WRITTEN = String.raw`(?<![:\\]):${CITE_DIRECTIVE}\[${LABEL}\]\{${ATTRIBUTES}\}`
const CITATION = new RegExp(WRITTEN, 'g')
const CITATION_AND_BLANKS_BEFORE = new RegExp(String.raw`(?:(?<![ \t])[ \t]+)?${WRITTEN}`, 'g')
const CITATION_CUT_SHORT = new RegExp(String.raw`[ \t]?:(?:c|ci|cit|${CITE_DIRECTIVE}(?:\[[^\n]*)?)$`)
const ATTRIBUTE = /(?:^|\s)([a-z]+)=(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)(?=\s|$))/gi
const REFERENCES: Readonly<Record<string, string>> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }
const LAST_CODE_POINT = 0x10ffff
const LONGEST_LABEL = 300

function referred(whole: string, decimal?: string, hex?: string, name?: string): string {
  if (name !== undefined) return REFERENCES[name] ?? whole
  const point = decimal === undefined ? Number.parseInt(hex ?? '', 16) : Number(decimal)
  return point > 0 && point <= LAST_CODE_POINT ? String.fromCodePoint(point) : whole
}

const decoded = (value: string): string => value.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, referred).trim()

const IN_A_LABEL = /[\\`*_[\]<&$~|:]/g
const IN_AN_ATTRIBUTE: Readonly<Record<string, string>> = { '&': '&amp;', '"': '&quot;', '`': '&#x60;', '|': '&#x7C;' }
const onOneLine = (value: string): string => value.replace(/\s+/g, ' ').trim()

export function citationOf(label: string, attributes: Readonly<Record<string, string | null | undefined>>): PageCitation | null {
  const stated = (name: string): string | null => attributes[name]?.trim() || null
  const page = Number(stated('page'))
  const url = stated('url')
  const citation = {
    label: label.trim(),
    document: stated('document'),
    url: url && /^https:\/\//i.test(url) ? url : null,
    page: Number.isInteger(page) && page > 0 ? page : null,
    clause: stated('clause'),
    quote: stated('quote'),
  }
  return citation.label && (citation.document || citation.url) ? citation : null
}

export function citationAttributes({ document, url, page, clause, quote }: Omit<PageCitation, 'label'>): Record<string, string> {
  const stated = { document, url, page: page === null ? null : String(page), clause, quote }
  return Object.fromEntries(Object.entries(stated).filter((entry): entry is [string, string] => Boolean(entry[1])))
}

/** Two citations with one key are one source at one place, and carry one number. */
export const citationKey = ({ document, url, page, clause, quote }: Omit<PageCitation, 'label'>): string => JSON.stringify([document ?? url, page, clause, quote])

function readAttributes(written: string): Record<string, string> {
  return Object.fromEntries([...written.matchAll(ATTRIBUTE)].map(([, name = '', double, single, bare]) => [name.toLowerCase(), decoded(double ?? single ?? bare ?? '')]))
}

type Written = (citation: PageCitation, whole: string) => string

function replaced(markdown: string, pattern: RegExp, written: Written): string {
  if (!markdown.includes(`:${CITE_DIRECTIVE}[`)) return markdown
  return outsideCode(markdown, (words) =>
    words.replace(pattern, (whole, label: string, attributes: string) => {
      const citation = citationOf(label.replace(/\\(.)/g, '$1'), readAttributes(attributes))
      return citation ? written(citation, whole) : whole
    })
  )
}

export const withCitations = (markdown: string, written: Written): string => replaced(markdown, CITATION, written)

export const withoutCitations = (markdown: string): string => replaced(markdown, CITATION_AND_BLANKS_BEFORE, () => '')

/** For the start of a page, whose last citation may have been cut in the middle. */
export const withoutCutCitation = (markdown: string): string => withoutCitations(markdown).replace(CITATION_CUT_SHORT, '')

export const withCitationsNamed = (markdown: string, name: (citation: PageCitation) => string = ({ label }) => label): string =>
  replaced(markdown, CITATION_AND_BLANKS_BEFORE, (citation) => ` (${name(citation)})`)

export function writtenCitation(citation: PageCitation): string {
  const label = onOneLine(citation.label).slice(0, LONGEST_LABEL).replace(IN_A_LABEL, String.raw`\$&`)
  const attributes = Object.entries(citationAttributes(citation)).map(([name, value]) => `${name}="${onOneLine(value).replace(/[&"`|]/g, (char) => IN_AN_ATTRIBUTE[char] ?? char)}"`)
  return `:${CITE_DIRECTIVE}[${label}]{${attributes.join(' ')}}`
}

export function citationsIn(markdown: string): PageCitation[] {
  const found = new Map<string, PageCitation>()
  withCitations(markdown, (citation, whole) => {
    const key = citationKey(citation)
    if (!found.has(key)) found.set(key, citation)
    return whole
  })
  return [...found.values()]
}
