import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'
import { bothEnds } from '@/lib/bim/reading-summary'
import type { BimReadElement } from '@/lib/bim/reading-types'
import type { JudgedGroup } from './judgement'
import type { BimHighlightStatus } from './model-index'
import { cutOverFloor, type BimSection, type BimViewerCameraState } from './viewer-camera'

const MOST_NAMED = 25
const LISTED_LINES = 6
/** A line with more elements than this gets its dots once it is chosen; before that they would bury the building. */
const DOTTED_AT_ONCE = 6

/** One element the check points at, with the number of its line in the list. */
export interface CheckFinding extends BimReadElement {
  topic: string
  number: number
  value: string | null
  words: string
  /** What a person would write down to hand this on: the element and what is said about it. */
  note: string
  status: BimHighlightStatus
  dotted: boolean
}

export interface ReadingLine {
  number: number
  reading: string
  value: string | null
  total: number
  elements: BimReadElement[]
}

export const nameOf = ({ name, globalId }: BimReadElement): string => name ?? globalId
const placeOf = (element: BimReadElement): string => [nameOf(element), element.storeyName].filter(Boolean).join(', ')

/** A title names its subject and what is read of it; a list reads better by the second. */
export function topicName(title: string): { subject: string; read: string } {
  const at = title.indexOf(': ')
  if (at < 0) return { subject: title, read: title }
  const read = title.slice(at + 2)
  return { subject: title.slice(0, at), read: read.charAt(0).toLocaleUpperCase() + read.slice(1) }
}

/** The values of one subject, smallest first, and after them what carries none. */
export function readingLines(subject: BimConfirmedReadings): ReadingLine[] {
  const gaps = Map.groupBy(subject.unknowns, ({ reading }) => reading)
  const unlisted = subject.unread - subject.unknowns.length
  return [
    ...subject.readings,
    ...[...gaps].map(([reading, elements], index) => ({ reading, value: null, total: elements.length + (index === 0 ? unlisted : 0), elements })),
  ].map((line, index) => ({ ...line, number: index + 1 }))
}

/** Lines without a value always stay in view, and of the values both ends. */
export function listedLines(lines: readonly ReadingLine[]): { low: ReadingLine[]; between: number; high: ReadingLine[] } {
  const gaps = lines.filter(({ value }) => value === null)
  const { low, between, high } = bothEnds(lines.filter(({ value }) => value !== null), LISTED_LINES)
  return { low, between, high: [...high, ...gaps] }
}

export function lineFindings(topic: string, line: ReadingLine, missing: string, dotted: boolean): CheckFinding[] {
  return line.elements.map((element) => ({
    ...element,
    topic,
    number: line.number,
    value: line.value,
    words: `${nameOf(element)} · ${line.value ?? missing}`,
    note: `${placeOf(element)}: ${line.reading}.`,
    status: 'info',
    dotted,
  }))
}

export function subjectFindings(subject: BimConfirmedReadings, missing: string): CheckFinding[] {
  const lines = readingLines(subject)
  const { low, high } = listedLines(lines)
  const listed = new Set([...low, ...high].map(({ number }) => number))
  return lines.flatMap((line) => lineFindings(subject.ruleId, line, missing, listed.has(line.number) && line.total <= DOTTED_AT_ONCE))
}

/** The figure of every element only one subject reads; where several do, none of them is the one a judgement is about. */
export function measuredValues(subjects: readonly BimConfirmedReadings[]): ReadonlyMap<string, string> {
  const values = new Map<string, string | null>()
  for (const { value, elements } of subjects.flatMap(({ readings }) => readings)) {
    for (const { globalId } of elements) values.set(globalId, values.has(globalId) ? null : value)
  }
  return new Map([...values].filter((entry): entry is [string, string] => entry[1] !== null))
}

/** Every element ARCHOS judged, numbered through in the order of its judgements. */
export function judgedFindings(
  groups: readonly JudgedGroup[],
  elements: ReadonlyMap<string, BimReadElement>,
  values: ReadonlyMap<string, string>,
): CheckFinding[] {
  return groups
    .flatMap(({ id, label, status, globalIds }) =>
      globalIds
        .flatMap((globalId) => elements.get(globalId) ?? [])
        .slice(0, MOST_NAMED)
        .map(({ globalId, name, storeyName }) => {
          const value = values.get(globalId) ?? null
          const element = { globalId, name, storeyName }
          return {
            ...element,
            topic: id,
            value,
            words: `${nameOf(element)} · ${value ?? label}`,
            note: `${placeOf(element)}: ${[label, value].filter(Boolean).join(', ')}.`,
            status,
            dotted: true,
          }
        }),
    )
    .map((finding, index) => ({ ...finding, number: index + 1 }))
}

/** Cut open just over the floor the findings share, so all of them are seen; over several floors nothing is cut and the rest turns to glass. */
export function checkCut(findings: readonly Pick<CheckFinding, 'storeyName'>[], floorOf: (storey: string | null) => number | null): BimSection | null {
  const floors = new Set(findings.map((finding) => floorOf(finding.storeyName)))
  const [floor] = floors
  return floors.size === 1 && floor !== null ? { atMetres: cutOverFloor(floor), flipped: false } : null
}

export const checkCamera = (section: BimSection | null): BimViewerCameraState => ({ view: 'iso', orthographic: false, section })
