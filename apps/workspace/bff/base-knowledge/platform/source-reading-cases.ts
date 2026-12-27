import type { PagePassage } from './comparison-store'
import { passageAround } from './passages'
import { quotesCarryAStatement } from './quote'
import { readerInput, type ReaderInput } from './reader-input'
import { bodyOf, claimsOf, recordIdOf } from './records'
import type { RecordBody } from './record-names'
import type { ReleaseBundle } from './release-wire'
import type { ProposedRecord } from './wire'

type Mistake = 'another_date' | 'another_place' | 'another_edition' | 'another_force' | 'another_name' | 'exception_dropped'

interface ReadingCase extends ReaderInput {
  /** Null for an entry as it was released. */
  mistake: Mistake | null
}

interface SourceReadingCases {
  cases: ReadingCase[]
  /** Released entries that never reach the reader: their quotes are too short. */
  tooShort: string[]
}

type Relation = Extract<ProposedRecord, { type: 'relation' }>

/** The first other value, so that a wrong entry says something another entry rightly says. */
const other = <T>(values: readonly (T | null | undefined)[], own: T | null | undefined): T | undefined =>
  values.find((value): value is T => value !== null && value !== undefined && JSON.stringify(value) !== JSON.stringify(own))

function wrongRelations(record: Relation, records: readonly ProposedRecord[]): [Mistake, ProposedRecord][] {
  const relations = records.filter((one): one is Relation => one.type === 'relation' && one.relationType === record.relationType)
  const sameTarget = relations.filter((one) => one.to.key === record.to.key && one.from.key !== record.from.key)
  const targetWork = records.find((one) => one.type === 'edition' && one.key === record.to.key)
  const editions = records.flatMap((one) => (one.type === 'edition' && targetWork?.type === 'edition' && one.workKey === targetWork.workKey ? [one.key] : []))
  const date = other(sameTarget.map((one) => one.validFrom), record.validFrom)
  const elsewhere = sameTarget[0]
  const to = other(editions, record.to.key)
  return [
    ...(date && record.validFrom ? [['another_date', { ...record, validFrom: date }] as [Mistake, ProposedRecord]] : []),
    ...(elsewhere ? [['another_place', { ...record, from: elsewhere.from, provision: elsewhere.provision }] as [Mistake, ProposedRecord]] : []),
    ...(to ? [['another_edition', { ...record, to: { ...record.to, key: to } }] as [Mistake, ProposedRecord]] : []),
    ...(record.mode === 'declared' ? [['another_force', { ...record, mode: 'dynamic_reference' }] as [Mistake, ProposedRecord]] : []),
    ...(record.anchors.length > 0 ? [['exception_dropped', { ...record, relationType: 'makes_binding', mode: 'declared', anchors: [] }] as [Mistake, ProposedRecord]] : []),
  ]
}

function wrongVersions(record: ProposedRecord, records: readonly ProposedRecord[]): [Mistake, ProposedRecord][] {
  switch (record.type) {
    case 'relation':
      return wrongRelations(record, records)
    case 'edition': {
      const editions = records.flatMap((one) => (one.type === 'edition' ? [one] : []))
      const siblings = editions.filter((one) => one.workKey === record.workKey)
      const issuedOn = other(editions.map((one) => one.issuedOn), record.issuedOn)
      const label = other(siblings.map((one) => one.label), record.label)
      return [
        ...(issuedOn && record.issuedOn ? [['another_date', { ...record, issuedOn }] as [Mistake, ProposedRecord]] : []),
        ...(label ? [['another_edition', { ...record, label }] as [Mistake, ProposedRecord]] : []),
      ]
    }
    case 'work': {
      const works = records.flatMap((one) => (one.type === 'work' && one.kind === record.kind ? [one] : []))
      const territoryIds = other(works.map((one) => one.territoryIds), record.territoryIds)
      const title = other(works.map((one) => one.title), record.title)
      return [
        ...(territoryIds ? [['another_place', { ...record, territoryIds }] as [Mistake, ProposedRecord]] : []),
        ...(title ? [['another_name', { ...record, title }] as [Mistake, ProposedRecord]] : []),
      ]
    }
    case 'authority': {
      const seat = other(records.flatMap((one) => (one.type === 'authority' ? [one.seatTerritoryId] : [])), record.seatTerritoryId)
      return seat ? [['another_place', { ...record, seatTerritoryId: seat, competenceTerritoryIds: [seat] }]] : []
    }
    default:
      return []
  }
}

/** Released entries as they are, and the same entries with one mistake each, beside the sources they were released with. */
export function sourceReadingCases(bundle: ReleaseBundle): SourceReadingCases {
  const pages = new Map(bundle.captures.map((capture) => [capture.captureId, capture]))
  const bodies = new Map<string, RecordBody>(bundle.records.map((record) => [recordIdOf(record), bodyOf(record)]))
  const cases: ReadingCase[] = []
  const tooShort: string[] = []
  for (const record of bundle.records) {
    if (record.type === 'source') continue
    if (!quotesCarryAStatement(record.citations.map((citation) => citation.quote ?? ''))) {
      tooShort.push(recordIdOf(record))
      continue
    }
    const passages = record.citations.flatMap((citation): PagePassage[] => {
      const page = pages.get(citation.captureId ?? '')
      const around = page?.text && citation.quote ? passageAround(citation.quote, page.text) : null
      return page && around && citation.quote ? [{ url: page.finalUrl ?? page.url, quote: citation.quote, around }] : []
    })
    if (passages.length < record.citations.length) continue
    const asCase = (mistake: Mistake | null, one: ProposedRecord) =>
      cases.push({ mistake, ...readerInput({ recordId: recordIdOf(record), type: one.type, claims: claimsOf(bodyOf(one)) }, passages, bodies) })
    asCase(null, record)
    for (const [mistake, wrong] of wrongVersions(record, bundle.records)) asCase(mistake, wrong)
  }
  return { cases, tooShort }
}
