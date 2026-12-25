import { printedRevisionCode, type RevisionFacts } from './revision-facts'

const SEP = '[ _.\\-]'
const COUNTED = `(?!${SEP}*(?:von|of)(?:$|${SEP}))`
const STATED_INDEX = new RegExp(`(?<=^|${SEP})(?:index|idx|ind|rev|revision)\\.?${SEP}?([a-z]|\\d{1,3})(?=$|${SEP})${COUNTED}`, 'gi')
const MORE_NUMBERS = new RegExp(`^${SEP}*\\d`)
const COMPARABLE = /^(?:[a-z]|\d{1,3})$/i

export interface IndexDisagreement {
  name: string
  inName: string
  titleBlock: string
}

export interface ReadDocument {
  metadata?: unknown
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

function statedIndex(name: string): string | null {
  const stem = name.replace(/\.[a-z0-9]{1,5}$/i, '')
  const [first, second] = [...stem.matchAll(STATED_INDEX)]
  if (!first || second) return null
  const isDate = kindOf(first[1]) === 'number' && MORE_NUMBERS.test(stem.slice(first.index + first[0].length))
  return isDate ? null : first[1]
}

/** One page, one title block, against a name that says „Index“ or „Rev“ once with the same kind of index. */
export function indexDisagreement(document: ReadDocument): IndexDisagreement | null {
  const name = deliveredName(document)
  const printed = printedRevisionCode(document.revisionFacts?.revision)
  if (!name || document.pageCount !== 1 || !printed || !COMPARABLE.test(printed)) return null
  const stated = statedIndex(name)
  if (!stated || kindOf(stated) !== kindOf(printed) || sameCode(stated) === sameCode(printed)) return null
  return { name, inName: sameCode(stated), titleBlock: sameCode(printed) }
}

export function withIndexInName(document: ReadDocument): RevisionFacts | null {
  const facts = document.revisionFacts ?? null
  const disagreement = indexDisagreement(document)
  return facts && disagreement ? { ...facts, fileNameSaysIndex: disagreement.inName } : facts
}
