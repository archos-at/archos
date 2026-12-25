import { documentDisplayName, readsAsFileName, splitDocumentName, type NamedDocument } from './display-name'
import { printedRevisionCode, type RevisionFacts } from './revision-facts'

const SEP = '[ _.\\-()\\[\\]]'
const STATED_INDEX = new RegExp(`(?<=^|${SEP})(?:(?:index|idx|rev|revision)\\.?${SEP}?([a-z]|\\d{1,3})|ind\\.?${SEP}?([a-z]))(?=$|${SEP})`, 'gi')
const YEAR = '(?:19|20)\\d{2}'
const MONTH = '(?:0?[1-9]|1[0-2])'
const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
const DATE = `(?:${YEAR}${SEP}?(?:0[1-9]|1[0-2])${SEP}?(?:0[1-9]|[12]\\d|3[01])|${DAY}${SEP}${MONTH}${SEP}(?:${YEAR}|\\d{2})|\\d{6})`
const SCALE = `(?:(?:m${SEP}?)?1(?:[:_\\-]|zu)\\d{2,4}|m\\d{2,4})`
const PAPER_FORMAT = 'a[0-4]'
const COPY_MARK = '(?: ?\\(\\d{1,2}\\)| \\d{1,2}| - (?:kopie|copy)(?: \\(\\d{1,2}\\))?)'
const MARK_AFTER_INDEX = new RegExp(`^${SEP}+(?:(?:v${SEP}*)?${DATE}|${SCALE}|${PAPER_FORMAT})(?=${SEP}|$)`, 'i')
const ENDS_THE_NAME = new RegExp(`^[)\\]]?${COPY_MARK}?[ _.\\-)\\]]*$`, 'i')
const DATE_FOLLOWS = new RegExp(`^${SEP}*${DATE}`)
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

const kindOf = (code: string): 'number' | 'letter' => (/^\d/.test(code) ? 'number' : 'letter')
const sameCode = (code: string): string => (kindOf(code) === 'number' ? String(Number(code)) : code.toUpperCase())

function withoutMarksOneByOne(after: string): string {
  let rest = after
  for (let mark = MARK_AFTER_INDEX.exec(rest); mark; mark = MARK_AFTER_INDEX.exec(rest)) rest = rest.slice(mark[0].length)
  return rest
}

function statedIndex(name: string): string | null {
  const text = name.normalize('NFC')
  const stem = readsAsFileName(text) ? splitDocumentName(text).stem : text
  const [only, second] = [...stem.matchAll(STATED_INDEX)]
  if (!only || second) return null
  const code = only[1] ?? only[2]
  const after = stem.slice(only.index + only[0].length)
  const isShortForDatedFrom = /^v$/i.test(code) && DATE_FOLLOWS.test(after)
  return ENDS_THE_NAME.test(withoutMarksOneByOne(after)) && !isShortForDatedFrom ? code : null
}

function recordedIn(metadata: unknown): { index: string; contentHash: string } | null {
  const recorded = (metadata as { arrivedNameIndex?: { index?: unknown; contentHash?: unknown } } | null | undefined)?.arrivedNameIndex
  return typeof recorded?.index === 'string' && typeof recorded.contentHash === 'string' ? { index: recorded.index, contentHash: recorded.contentHash } : null
}

/** A replaced document keeps its old name, so what the arriving name states is recorded with the content. */
export function deliveryOf(file: { name: string; copyOf?: { metadata: unknown } }, contentHash: string) {
  const index = file.copyOf ? null : statedIndex(file.name)
  const recorded = file.copyOf ? recordedIn(file.copyOf.metadata) : index && { index, contentHash }
  return recorded ? { arrivedNameIndex: recorded } : {}
}

/** One page, one title block, against a name that still states the index its content arrived under. */
export function indexDisagreement(document: ReadDocument): IndexDisagreement | null {
  const recorded = recordedIn(document.metadata)
  const printed = printedRevisionCode(document.revisionFacts?.revision)
  if (!recorded || recorded.contentHash !== document.contentHash || document.pageCount !== 1 || !printed || !COMPARABLE.test(printed)) return null
  const name = documentDisplayName(document)
  const stated = statedIndex(name)
  if (!stated || sameCode(stated) !== sameCode(recorded.index)) return null
  if (kindOf(stated) !== kindOf(printed) || sameCode(stated) === sameCode(printed)) return null
  return { name, inName: stated, titleBlock: printed }
}

/** `onDrawing`: the reading classed the page as a drawing. A letter or a list naming an index is not the plan. */
export function withIndexInName(document: ReadDocument, onDrawing: boolean): RevisionFacts | null {
  const facts = document.revisionFacts ?? null
  const disagreement = onDrawing ? indexDisagreement(document) : null
  return facts && disagreement ? { ...facts, fileNameSaysIndex: disagreement.inName } : facts
}
