import { printedRevisionCode, type RevisionFacts } from './revision-facts'

const SEP = '[ _.\\-]'
const STATED_INDEX = new RegExp(`(?<=^|${SEP})(?:index|idx|ind|rev|revision)\\.?${SEP}?([a-z]|\\d{1,3})(?=$|${SEP})`, 'gi')
const COMPARABLE = /^(?:[a-z]|\d{1,3})$/i

export interface IndexDisagreement {
  fileName: string
  titleBlock: string
}

const kindOf = (code: string): 'number' | 'letter' => (/^\d/.test(code) ? 'number' : 'letter')
const sameCode = (code: string): string => (kindOf(code) === 'number' ? String(Number(code)) : code.toUpperCase())

/** Only a name that says „Index“ or „Rev“ once, against a title block that prints the same kind of index. */
export function indexDisagreement(filename: string, facts: RevisionFacts | null | undefined): IndexDisagreement | null {
  const printed = printedRevisionCode(facts?.revision)
  if (!printed || !COMPARABLE.test(printed)) return null
  const stem = filename.replace(/\.[a-z0-9]{1,5}$/i, '')
  const stated = [...stem.matchAll(STATED_INDEX)].map((match) => match[1])
  if (stated.length !== 1 || kindOf(stated[0]) !== kindOf(printed)) return null
  if (sameCode(stated[0]) === sameCode(printed)) return null
  return { fileName: sameCode(stated[0]), titleBlock: sameCode(printed) }
}

export function withIndexInName(filename: string, facts: RevisionFacts | null | undefined): RevisionFacts | null {
  const disagreement = indexDisagreement(filename, facts)
  if (!facts || !disagreement) return facts ?? null
  return { ...facts, fileNameSaysIndex: disagreement.fileName }
}
