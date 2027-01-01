import type { KnowledgeRecordType } from '@/lib/base-knowledge/wire/vocab'
import type { PagePassage } from './comparison-store'
import { nameOf, type RecordBody, stringsIn } from './record-names'

/** Our own filing and our own test questions; no official page states them. */
const SET_BY_THE_OFFICE: Partial<Record<KnowledgeRecordType, readonly string[]>> = {
  manifestation: ['corpusFile', 'form', 'language', 'licenceClass'],
  work: ['connectsBy'],
  relation: ['fromType', 'toType'],
  territory: ['coverageLevel'],
  ruleset: ['purpose', 'payloadSchema'],
  golden_case: ['question', 'language', 'context', 'mustNot', 'tags'],
}

export interface ProposedEntry {
  recordId: string
  type: KnowledgeRecordType
  claims: readonly { path: string; value: unknown }[]
}

const says = (value: unknown): boolean =>
  value !== null && value !== undefined && value !== '' && !(typeof value === 'object' && Object.keys(value).length === 0)

/** By content, so the same entry over the same pages reads the same in any request. */
const inReadingOrder = (passages: readonly PagePassage[]): PagePassage[] =>
  passages
    .map(({ url, quote, around }) => ({ passage: { url, quote, around }, place: JSON.stringify([url, quote, around]) }))
    .sort((one, next) => (one.place < next.place ? -1 : one.place > next.place ? 1 : 0))
    .map(({ passage }) => passage)

/** All the second reader sees: the entry, what its ids stand for, and the text of its sources. Nothing of who wrote it. */
export function readerInput(entry: ProposedEntry, passages: readonly PagePassage[], bodies: ReadonlyMap<string, RecordBody>) {
  const claims = Object.fromEntries(entry.claims.filter((claim) => says(claim.value)).map((claim) => [claim.path, claim.value]))
  const ids = [...new Set(stringsIn(claims))].sort()
  return {
    entry: {
      type: entry.type,
      id: entry.recordId,
      claims,
      names: Object.fromEntries(ids.flatMap((id) => (nameOf(id, bodies) ? [[id, nameOf(id, bodies)!]] : []))),
      set_by_the_office: (SET_BY_THE_OFFICE[entry.type] ?? []).filter((path) => path in claims),
    },
    sources: inReadingOrder(passages),
  }
}

export type ReaderInput = ReturnType<typeof readerInput>
