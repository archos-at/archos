import { isAgentKind } from '@/lib/agent-kind'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { isMeasureShape } from '@/lib/annotations/measure-shapes'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { isOfficeOnly } from './walk'
import type {
  MeetingPersonView,
  MinutesContent,
  MinutesContents,
  MinutesCopy,
  MinutesDecision,
  MinutesItem,
  MinutesItemKind,
  MinutesPerson,
  MinutesReading,
  MinutesStatus,
} from './wire'

export type MinutesSource = Pick<
  AnnotationView,
  | 'id'
  | 'number'
  | 'page'
  | 'x'
  | 'y'
  | 'shape'
  | 'kind'
  | 'body'
  | 'status'
  | 'authorKind'
  | 'acceptedBy'
  | 'acceptedByName'
  | 'createdBy'
  | 'createdByName'
  | 'createdAt'
  | 'closedAt'
  | 'assigneeUserId'
  | 'assigneeName'
  | 'dueOn'
  | 'revisionNumber'
> &
  Partial<Pick<AnnotationView, 'title' | 'sharedWith' | 'sentAt' | 'doneHow' | 'change' | 'notedBy' | 'carryPlace'>>

export interface MinutesRecord {
  annotationId: string
  decision: string | null
  closed: boolean
}

export interface MinutesInput {
  documentId: string
  sheet: string
  office: string | null
  project: string | null
  revisionNumber: number | null
  asOf: Date
  day: string
  annotations: readonly MinutesSource[]
  review: { startedAt: string; people: readonly ReviewPersonView[]; dueOn: string | null } | null
  meeting: { startedAt: string; endedAt: string | null; day: string; people: readonly MeetingPersonView[] } | null
  records: readonly MinutesRecord[]
  decider: string | null
  readings?: readonly MinutesReading[]
  distribution?: readonly MinutesPerson[]
  contents: MinutesContents
}

const TITLE_LENGTH = 120

export const itemTitle = (item: Pick<AnnotationView, 'body'> & { title?: string | null }): string => {
  const given = item.title?.trim()
  if (given) return given
  const line = item.body.split('\n')[0]?.trim() ?? ''
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1)}…` : line
}

const isSuggestion = (item: MinutesSource) => item.status === 'proposed' || (isAgentKind(item.authorKind) && !item.acceptedBy)

function kindOf(item: MinutesSource): MinutesItemKind {
  if (isSuggestion(item)) return 'suggestion'
  return item.kind === 'defect' ? 'correction' : item.kind === 'question' ? 'question' : 'note'
}

function statusOf(item: MinutesSource): MinutesStatus {
  if (item.status === 'proposed') return 'not_decided'
  if (item.status === 'resolved') return 'closed'
  if (item.status === 'dismissed') return 'dismissed'
  return 'open'
}

const raiserOf = (item: MinutesSource): string | null =>
  isAgentKind(item.authorKind) ? (item.acceptedBy ?? null) : item.createdBy

function holderOf(item: MinutesSource): string | null {
  if (item.status !== 'open') return null
  return item.sentAt ? raiserOf(item) : item.assigneeUserId
}

/** The revision that brought a correction: the one it was carried onto and closed on, else the one after its own. */
function broughtByRevision(item: MinutesSource): number | null {
  if (item.kind === 'change' || item.status !== 'resolved' || item.doneHow !== 'changed' || item.revisionNumber === null) return null
  return item.carryPlace ? item.revisionNumber : item.revisionNumber + 1
}

const within = (at: string, from: string, to: string | null) => at >= from && (to === null || at <= to)

export function minutesOf(input: MinutesInput): MinutesContent {
  const names = new Map<string, string>()
  for (const person of input.review?.people ?? []) names.set(person.personId, person.name)
  for (const person of input.meeting?.people ?? []) names.set(person.personId, person.name)
  for (const item of input.annotations) {
    if (item.assigneeUserId && item.assigneeName) names.set(item.assigneeUserId, item.assigneeName)
    if (item.createdByName && !names.has(item.createdBy)) names.set(item.createdBy, item.createdByName)
    if (item.acceptedBy && item.acceptedByName && !names.has(item.acceptedBy)) names.set(item.acceptedBy, item.acceptedByName)
  }
  const nameOf = (personId: string | null) => (personId ? (names.get(personId) ?? personId) : null)
  const records = new Map(input.records.map((record) => [record.annotationId, record]))
  const meeting = input.meeting
  const roundStart = input.review?.startedAt ?? null
  const pinOf = (item: MinutesSource) => ({ page: item.page, x: item.x, y: item.y })

  const decisionOf = (item: MinutesSource): { decision: MinutesDecision; decisionText: string | null } => {
    const record = records.get(item.id)
    if (record?.decision) return { decision: 'recorded', decisionText: record.decision }
    if (record?.closed) return { decision: 'closed', decisionText: null }
    if (record) return { decision: 'discussed', decisionText: null }
    if (!meeting) return { decision: 'none', decisionText: null }
    if (within(item.createdAt, meeting.startedAt, meeting.endedAt)) return { decision: 'raised', decisionText: null }
    return { decision: 'not_discussed', decisionText: null }
  }

  const items: MinutesItem[] = input.annotations
    .filter((item) => !isMeasureShape(item.shape) && item.kind !== 'change')
    .filter((item) => {
      if (item.status === 'open' || item.status === 'proposed') return true
      return roundStart !== null && item.closedAt !== null && item.closedAt >= roundStart
    })
    .map((item) => ({
      annotationId: item.id,
      number: item.number,
      kind: kindOf(item),
      title: itemTitle(item),
      ...decisionOf(item),
      actionBy: item.status === 'proposed' ? input.decider : nameOf(holderOf(item)),
      dueOn: item.dueOn,
      status: statusOf(item),
      officeOnly: isOfficeOnly(item),
      byAgent: isAgentKind(item.authorKind) && !item.acceptedBy,
      pin: pinOf(item),
    }))
    .sort((a, b) => a.number - b.number)

  const revision = input.revisionNumber
  const byNumber = (a: MinutesSource, b: MinutesSource) => a.number - b.number
  const asked = input.annotations
    .filter((item) => revision !== null && broughtByRevision(item) === revision)
    .sort(byNumber)
  const unasked = input.annotations.filter((item) => item.kind === 'change' && revision !== null && item.change?.revision === revision).sort(byNumber)
  const changes = [
    ...asked.map((item) => ({
      annotationId: item.id,
      title: itemTitle(item),
      answers: item.number,
      notedBy: [],
      officeOnly: isOfficeOnly(item),
      pin: pinOf(item),
    })),
    ...unasked.map((item) => ({
      annotationId: item.id,
      title: itemTitle(item),
      answers: null,
      notedBy: (item.notedBy ?? []).map((note) => note.name ?? nameOf(note.personId) ?? note.personId),
      officeOnly: isOfficeOnly(item),
      pin: pinOf(item),
    })),
  ]

  const asPerson = (person: Pick<MeetingPersonView, 'personId' | 'name' | 'label' | 'external'>): MinutesPerson => ({
    personId: person.personId,
    name: person.name,
    label: person.label,
    external: person.external,
  })
  const responses = (input.review?.people ?? [])
    .filter((person) => person.role === 'responds' || person.role === 'follows')
    .map((person) => ({
      name: person.name,
      label: person.label,
      follows: person.role === 'follows',
      response: person.response,
      respondedOn: person.respondedAt ? calendarDayIn(OFFICE_TIME_ZONE, new Date(person.respondedAt)) : null,
      dueOn: input.review?.dueOn ?? null,
    }))

  return {
    copy: 'office',
    office: input.office,
    project: input.project,
    sheet: input.sheet,
    documentId: input.documentId,
    revisionNumber: revision,
    asOf: input.asOf.toISOString(),
    day: input.day,
    meeting: meeting
      ? {
          day: meeting.day,
          present: meeting.people.filter((person) => person.present).map(asPerson),
          absent: meeting.people.filter((person) => !person.present).map(asPerson),
        }
      : null,
    items,
    changes: { sinceRevision: revision !== null && revision > 1 ? revision - 1 : null, rows: changes },
    readings: [...(input.readings ?? [])],
    distribution: [...(input.distribution ?? [])],
    responses,
    contents: input.contents,
    leftOut: null,
  }
}

const inContents = (item: MinutesItem, contents: MinutesContents): boolean => {
  if (item.status === 'closed' || item.status === 'dismissed') return contents.closed
  if (item.kind === 'suggestion') return contents.suggestions
  return contents.open
}

export function composeMinutes(content: MinutesContent, copy: MinutesCopy, contents: MinutesContents = content.contents): MinutesContent {
  const items = content.items.filter((item) => inContents(item, contents))
  const changes = contents.changes ? content.changes.rows : []
  if (copy === 'office') {
    return { ...content, copy, contents, items, changes: { ...content.changes, rows: changes }, leftOut: null }
  }
  const keptItems = items.filter((item) => !item.officeOnly)
  const keptChanges = changes.filter((change) => !change.officeOnly)
  const keptReadings = content.readings.filter((reading) => !reading.officeOnly)
  return {
    ...content,
    copy,
    contents,
    items: keptItems,
    changes: { ...content.changes, rows: keptChanges },
    readings: keptReadings,
    leftOut: {
      items: items.length - keptItems.length + (changes.length - keptChanges.length),
      readings: content.readings.length - keptReadings.length,
    },
  }
}

export const closedSince = <T extends Pick<AnnotationView, 'status' | 'closedAt' | 'shape'>>(annotations: readonly T[], since: string | null): T[] =>
  annotations.filter(
    (annotation) =>
      (annotation.status === 'resolved' || annotation.status === 'dismissed') &&
      !isMeasureShape(annotation.shape) &&
      annotation.closedAt !== null &&
      (since === null || annotation.closedAt >= since)
  )
