import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'
import { bothEnds } from '@/lib/bim/reading-summary'
import type { BimReadElement } from '@/lib/bim/reading-types'
import type { JudgedGroup } from './judgement'
import type { BimHighlightStatus, BimViewerElement } from './model-index'
import { cutOverFloor, type BimSection, type BimViewerCameraState } from './viewer-camera'

const MOST_NAMED_PER_JUDGEMENT = 25
const LISTED_LINES = 6
const MOST_DOTTED_BEFORE_CHOSEN = 6

export interface CheckFinding extends BimReadElement {
  topic: string
  number: number
  value: string | null
  words: string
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

export function topicName(title: string): { subject: string; read: string } {
  const at = title.indexOf(': ')
  if (at < 0) return { subject: title, read: title }
  const read = title.slice(at + 2)
  return { subject: title.slice(0, at), read: read.charAt(0).toLocaleUpperCase() + read.slice(1) }
}

export function valueRange(first: string, last: string): [string, string] {
  const unit = / \D*$/.exec(last)?.[0]
  return [unit && first.endsWith(unit) ? first.slice(0, -unit.length) : first, last]
}

export const isDottedAtOnce = ({ total }: Pick<ReadingLine, 'total'>): boolean => total <= MOST_DOTTED_BEFORE_CHOSEN

export function readingLines(subject: BimConfirmedReadings): ReadingLine[] {
  const gaps = Map.groupBy(subject.unknowns, ({ reading }) => reading)
  const unlisted = subject.unread - subject.unknowns.length
  const lines = [
    ...subject.readings,
    ...[...gaps].map(([reading, elements], index) => ({ reading, value: null, total: elements.length + (index === 0 ? unlisted : 0), elements })),
  ]
  const numbered = [...lines.filter(isDottedAtOnce), ...lines.filter((line) => !isDottedAtOnce(line))]
  return lines.map((line) => ({ ...line, number: numbered.indexOf(line) + 1 }))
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
  return lines.flatMap((line) => lineFindings(subject.ruleId, line, missing, listed.has(line.number) && isDottedAtOnce(line)))
}

const valuesOf = (subjects: readonly BimConfirmedReadings[], ruleId: string | null): ReadonlyMap<string, string> =>
  new Map(subjects.filter((subject) => subject.ruleId === ruleId).flatMap(({ readings }) => readings.flatMap(({ value, elements }) => elements.map(({ globalId }) => [globalId, value] as const))))

const states = (label: string, value: string): boolean =>
  label.split(value).some((before, at, parts) => at + 1 < parts.length && !/[\p{L}\d.,]$/u.test(before) && !/^[\p{L}\p{N}/]/u.test(parts[at + 1]))

export function judgedFindings(
  groups: readonly JudgedGroup[],
  elements: ReadonlyMap<string, BimReadElement>,
  subjects: readonly BimConfirmedReadings[],
): CheckFinding[] {
  return groups
    .flatMap(({ id, label, status, globalIds, ruleId, value: stated }) => {
      const values = valuesOf(subjects, ruleId)
      return globalIds
        .flatMap((globalId) => elements.get(globalId) ?? [])
        .slice(0, MOST_NAMED_PER_JUDGEMENT)
        .map(({ globalId, name, storeyName }) => {
          const value = stated ?? values.get(globalId) ?? null
          const element = { globalId, name, storeyName }
          return {
            ...element,
            topic: id,
            value,
            words: `${nameOf(element)} · ${value ?? label}`,
            note: `${placeOf(element)}: ${(value === null || states(label, value) ? [label] : [label, value]).join(', ')}.`,
            status,
            dotted: true,
          }
        })
    })
    .map((finding, index) => ({ ...finding, number: index + 1 }))
}

export type FloorOf = (finding: Pick<CheckFinding, 'globalId' | 'storeyName'>) => number | null

export function floorToCutOver(
  elements: readonly Pick<BimViewerElement, 'globalId' | 'ifcType' | 'predefinedType'>[],
  floorOf: (storey: string | null) => number | null,
): FloorOf {
  const roofs = new Set(elements.filter(({ ifcType, predefinedType }) => ifcType === 'IfcRoof' || predefinedType === 'ROOF').map(({ globalId }) => globalId))
  return ({ globalId, storeyName }) => (roofs.has(globalId) ? null : floorOf(storeyName))
}

/** Cut open just over the floor the findings share, so all of them are seen; over several floors, or for a roof, nothing is cut and the rest turns to glass. */
export function checkCut(findings: readonly Pick<CheckFinding, 'globalId' | 'storeyName'>[], floorOf: FloorOf): BimSection | null {
  const floors = new Set(findings.map(floorOf))
  const [floor] = floors
  return floors.size === 1 && floor !== null ? { atMetres: cutOverFloor(floor), flipped: false } : null
}

export const checkCamera = (section: BimSection | null): BimViewerCameraState => ({ view: 'iso', orthographic: false, section })

/** What is coloured in the model: what carries a dot, and all of it only where nothing stands out. */
export function coloured(findings: readonly CheckFinding[]): readonly CheckFinding[] {
  const dotted = findings.filter((finding) => finding.dotted)
  return dotted.length > 0 ? dotted : findings
}
