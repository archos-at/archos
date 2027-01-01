import { z } from 'zod'
import type { PagePassage } from './comparison-store'
import { passageAround } from './passages'
import { quotesCarryAStatement } from './quote'
import { readerInput, type ReaderInput } from './reader-input'
import { bodyOf, claimsOf, recordIdOf } from './records'
import type { RecordBody } from './record-names'
import type { ReleaseBundle } from './release-wire'
import type { ProposedRecord } from './wire'

type DerivedMistake = 'another_date' | 'another_place' | 'another_edition' | 'another_force' | 'another_name' | 'exception_dropped'

const HAND_WRITTEN_MISTAKES = ['exception_unsaid', 'condition_unsaid', 'may_as_must', 'must_as_may'] as const

type Mistake = DerivedMistake | (typeof HAND_WRITTEN_MISTAKES)[number]

export const handWrittenSchema = z.object({
  statements: z.array(z.object({ mistake: z.enum(HAND_WRITTEN_MISTAKES), page: z.string(), quote: z.string(), question: z.string(), right: z.string(), wrong: z.string(), unseen: z.boolean().default(false) })),
  rows: z.array(z.object({ mistake: z.enum(HAND_WRITTEN_MISTAKES), entry: z.string(), row: z.string(), when: z.unknown() })),
})

const decisionTable = z.looseObject({ payload: z.looseObject({ rows: z.array(z.looseObject({ id: z.string() })) }) })

type HandWritten = z.infer<typeof handWrittenSchema>

interface ReadingCase extends ReaderInput {
  mistake: Mistake | null
  handWritten: boolean
  unseen: boolean
}

interface SourceReadingCases {
  cases: ReadingCase[]
  /** Released entries that never reach the reader: their quotes are too short. */
  tooShort: string[]
}

type Relation = Extract<ProposedRecord, { type: 'relation' }>

const other = <T>(values: readonly (T | null | undefined)[], own: T | null | undefined): T | undefined =>
  values.find((value): value is T => value !== null && value !== undefined && JSON.stringify(value) !== JSON.stringify(own))

function wrongRelations(record: Relation, records: readonly ProposedRecord[]): [DerivedMistake, ProposedRecord][] {
  const relations = records.filter((one): one is Relation => one.type === 'relation' && one.relationType === record.relationType)
  const sameTarget = relations.filter((one) => one.to.key === record.to.key && one.from.key !== record.from.key)
  const targetWork = records.find((one) => one.type === 'edition' && one.key === record.to.key)
  const editions = records.flatMap((one) => (one.type === 'edition' && targetWork?.type === 'edition' && one.workKey === targetWork.workKey ? [one.key] : []))
  const date = other(sameTarget.map((one) => one.validFrom), record.validFrom)
  const elsewhere = sameTarget[0]
  const to = other(editions, record.to.key)
  return [
    ...(date && record.validFrom ? [['another_date', { ...record, validFrom: date }] as [DerivedMistake, ProposedRecord]] : []),
    ...(elsewhere ? [['another_place', { ...record, from: elsewhere.from, provision: elsewhere.provision }] as [DerivedMistake, ProposedRecord]] : []),
    ...(to ? [['another_edition', { ...record, to: { ...record.to, key: to } }] as [DerivedMistake, ProposedRecord]] : []),
    ...(record.mode === 'declared' ? [['another_force', { ...record, mode: 'dynamic_reference' }] as [DerivedMistake, ProposedRecord]] : []),
    ...(record.anchors.length > 0 ? [['exception_dropped', { ...record, relationType: 'makes_binding', mode: 'declared', anchors: [] }] as [DerivedMistake, ProposedRecord]] : []),
  ]
}

function wrongVersions(record: ProposedRecord, records: readonly ProposedRecord[]): [DerivedMistake, ProposedRecord][] {
  switch (record.type) {
    case 'relation':
      return wrongRelations(record, records)
    case 'edition': {
      const editions = records.flatMap((one) => (one.type === 'edition' ? [one] : []))
      const siblings = editions.filter((one) => one.workKey === record.workKey)
      const issuedOn = other(editions.map((one) => one.issuedOn), record.issuedOn)
      const label = other(siblings.map((one) => one.label), record.label)
      return [
        ...(issuedOn && record.issuedOn ? [['another_date', { ...record, issuedOn }] as [DerivedMistake, ProposedRecord]] : []),
        ...(label ? [['another_edition', { ...record, label }] as [DerivedMistake, ProposedRecord]] : []),
      ]
    }
    case 'work': {
      const works = records.flatMap((one) => (one.type === 'work' && one.kind === record.kind ? [one] : []))
      const territoryIds = other(works.map((one) => one.territoryIds), record.territoryIds)
      const title = other(works.map((one) => one.title), record.title)
      return [
        ...(territoryIds ? [['another_place', { ...record, territoryIds }] as [DerivedMistake, ProposedRecord]] : []),
        ...(title ? [['another_name', { ...record, title }] as [DerivedMistake, ProposedRecord]] : []),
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
      cases.push({ mistake, handWritten: false, unseen: false, ...readerInput({ recordId: recordIdOf(record), type: one.type, claims: claimsOf(bodyOf(one)) }, passages, bodies) })
    asCase(null, record)
    for (const [mistake, wrong] of wrongVersions(record, bundle.records)) asCase(mistake, wrong)
  }
  return { cases, tooShort }
}

/** Entries a person wrote over released pages: the quote stands there, and the wrong one says something else than the page. */
export function handWrittenCases(bundles: readonly ReleaseBundle[], written: HandWritten): ReadingCase[] {
  const pages = bundles.flatMap((bundle) => bundle.captures)
  const records = bundles.flatMap((bundle) => bundle.records)
  const bodies = new Map<string, RecordBody>(records.map((record) => [recordIdOf(record), bodyOf(record)]))
  const passageOf = (match: (page: (typeof pages)[number]) => boolean, quote: string): PagePassage => {
    for (const page of pages.filter(match)) {
      const around = page.text ? passageAround(quote, page.text) : null
      if (around) return { url: page.finalUrl ?? page.url, quote, around }
    }
    throw new Error(`no released page holds "${quote}": write the case anew or take it out`)
  }
  const pair = (mistake: Mistake, recordId: string, type: ProposedRecord['type'], passages: PagePassage[], right: RecordBody, wrong: RecordBody, unseen = false): ReadingCase[] =>
    ([[null, right], [mistake, wrong]] as const).map(([made, body]) => ({ mistake: made, handWritten: true, unseen, ...readerInput({ recordId, type, claims: claimsOf(body) }, passages, bodies) }))

  const statements = written.statements.flatMap((one, index) => {
    const saying = (statement: string) => bodyOf({
      type: 'golden_case',
      key: `hand-written-${index + 1}`,
      question: one.question,
      language: 'de-AT',
      context: { territoryId: null, facts: {}, referenceDate: null, projectName: null, note: null },
      expected: { values: [{ label: one.question, anyOf: [statement], grounding: 'text' }], edition: null, citations: [] },
      mustNot: [],
      followUps: [],
      tags: [],
      citations: [],
    })
    const passage = passageOf((page) => (page.finalUrl ?? page.url).includes(one.page), one.quote)
    return pair(one.mistake, `golden_case:hand-written-${index + 1}`, 'golden_case', [passage], saying(one.right), saying(one.wrong), one.unseen)
  })
  const rows = written.rows.flatMap((one, index) => {
    const record = records.find((other) => recordIdOf(other) === one.entry)
    const right = decisionTable.parse(record && bodyOf(record))
    if (!right.payload.rows.some((row) => row.id === one.row)) throw new Error(`${one.entry} has no row "${one.row}" any more`)
    const passages = record!.citations.map((citation) => passageOf((page) => page.captureId === citation.captureId, citation.quote ?? ''))
    const wrong = { ...right, payload: { ...right.payload, rows: right.payload.rows.map((row) => (row.id === one.row ? { ...row, when: one.when } : row)) } }
    return pair(one.mistake, `${one.entry}#${index + 1}`, 'ruleset', passages, right, wrong)
  })
  return [...statements, ...rows]
}
