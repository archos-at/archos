import { documentDisplayName, readsAsFileName, splitDocumentName, type NamedDocument } from './display-name'
import { printedRevisionCode, type RevisionFacts } from './revision-facts'

const SEP = '[ _.\\-]'
const STATED_INDEX = new RegExp(`(?<=^|${SEP})(?:index|idx|ind|rev|revision)\\.?${SEP}?([a-z]|\\d{1,3})(?=$|${SEP})`, 'gi')
const YEAR = '(?:19|20)\\d{2}'
const MONTH = '(?:0?[1-9]|1[0-2])'
const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
const DATE = `(?:${YEAR}${SEP}?(?:0[1-9]|1[0-2])${SEP}?(?:0[1-9]|[12]\\d|3[01])|${DAY}${SEP}${MONTH}${SEP}(?:${YEAR}|\\d{2})|\\d{6})`
const SCALE = `(?:m${SEP}?)?1[:_\\-]\\d{2,4}`
const ENDS_THE_NAME = new RegExp(`^(?:${SEP}+(?:${DATE}|${SCALE}))*$`, 'i')
const HOLDS_DATE = new RegExp(DATE)
const WORD_OF_A_SENTENCE = new RegExp(`(?:^|${SEP})\\p{Ll}+${SEP}+$`, 'u')
const LOWER_CASE_LETTER = /^\p{Ll}$/u
const COMPARABLE = /^(?:[a-z]|\d{1,3})$/i

export interface IndexDisagreement {
  name: string
  inName: string
  titleBlock: string
}

export interface ReadDocument extends NamedDocument {
  metadata: unknown
  contentHash?: string | null
  pageCount?: number | null
  revisionFacts?: RevisionFacts | null
}

/** A replaced document keeps its old name, so the name a content came in under is recorded with the content. */
export const deliveredAs = (name: string, contentHash: string) => ({ delivered: { name, contentHash } })

export function deliveryOf(file: { name: string; copyOf?: { metadata: unknown } }, contentHash: string) {
  if (!file.copyOf) return deliveredAs(file.name, contentHash)
  const delivered = (file.copyOf.metadata as { delivered?: unknown } | null | undefined)?.delivered
  return delivered ? { delivered } : {}
}

function deliveredName({ metadata, contentHash }: ReadDocument): string | null {
  const delivered = (metadata as { delivered?: { name?: unknown; contentHash?: unknown } } | null | undefined)?.delivered
  return typeof delivered?.name === 'string' && contentHash && delivered.contentHash === contentHash ? delivered.name : null
}

const kindOf = (code: string): 'number' | 'letter' => (/^\d/.test(code) ? 'number' : 'letter')
const sameCode = (code: string): string => (kindOf(code) === 'number' ? String(Number(code)) : code.toUpperCase())

/** Only an index that ends the name counts, and not after a word of a sentence: “changes since rev B” is about another plan. */
function statedIndex(name: string): string | null {
  const text = name.normalize('NFC')
  const stem = readsAsFileName(text) ? splitDocumentName(text).stem : text
  const [only, second] = [...stem.matchAll(STATED_INDEX)]
  if (!only || second || WORD_OF_A_SENTENCE.test(stem.slice(0, only.index))) return null
  const code = only[1]
  const after = stem.slice(only.index + only[0].length)
  const isAbbreviationBeforeDate = LOWER_CASE_LETTER.test(code) && HOLDS_DATE.test(after)
  return ENDS_THE_NAME.test(after) && !isAbbreviationBeforeDate ? sameCode(code) : null
}

/** One page, one title block, against a name that still says the index its content arrived under. */
export function indexDisagreement(document: ReadDocument): IndexDisagreement | null {
  const delivered = deliveredName(document)
  const printed = printedRevisionCode(document.revisionFacts?.revision)
  if (!delivered || document.pageCount !== 1 || !printed || !COMPARABLE.test(printed)) return null
  const name = documentDisplayName(document)
  const stated = statedIndex(delivered)
  if (!stated || statedIndex(name) !== stated) return null
  if (kindOf(stated) !== kindOf(printed) || stated === sameCode(printed)) return null
  return { name, inName: stated, titleBlock: sameCode(printed) }
}

export function withIndexInName(document: ReadDocument): RevisionFacts | null {
  const facts = document.revisionFacts ?? null
  const disagreement = indexDisagreement(document)
  return facts && disagreement ? { ...facts, fileNameSaysIndex: disagreement.inName } : facts
}
