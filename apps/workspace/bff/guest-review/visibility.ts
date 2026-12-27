import { AGENT_KIND } from '@/lib/agent-kind'
import type { Document } from '@/lib/db/schema/documents'
import { toView } from '@/lib/annotations/annotation-views'
import type { AnnotationRecord } from '@/lib/annotations/repository'
import { isMeasureShape } from '@/lib/annotations/measure-shapes'
import { SHARED_WITH_ALL, type AnnotationView, type ChangeFacts } from '@/lib/annotations/types'
import { holderOf, raiserOf } from '@/lib/drawing-reviews/holder'
import type { ReviewRecord } from '@/lib/drawing-reviews/repository'
import type { ReviewView } from '@/lib/drawing-reviews/wire'

/** `item` in full, `change` only the change the revision made there, null not even that it exists (ADR-0214). */
export type GuestSight = 'item' | 'change' | null

export type SightFacts = Pick<
  AnnotationRecord,
  'status' | 'kind' | 'shape' | 'sharedWith' | 'authorKind' | 'createdBy' | 'acceptedBy' | 'assigneeUserId' | 'sentAt' | 'doneBy' | 'change'
>

export function seesItem(record: SightFacts, guestId: string): boolean {
  const shared = record.sharedWith ?? []
  return (
    shared.includes(SHARED_WITH_ALL) ||
    shared.includes(guestId) ||
    raiserOf(record) === guestId ||
    holderOf(record) === guestId ||
    record.assigneeUserId === guestId ||
    record.doneBy === guestId
  )
}

export function guestSight(record: SightFacts, guestId: string): GuestSight {
  if (record.status === 'proposed') return null
  if (seesItem(record, guestId)) return 'item'
  if (isMeasureShape(record.shape)) return null
  return record.kind === 'change' || record.change ? 'change' : null
}

type Names = ReadonlyMap<string, { name: string }>

export interface GuestViewContext {
  guestId: string
  document: Document
  names: Names
}

export function changeSummary(change: ChangeFacts | null | undefined): string {
  if (!change) return 'Changed in this revision'
  const what = [change.before, change.after].every(Boolean)
    ? `${change.before} → ${change.after}`
    : (change.after ?? change.before ?? 'changed')
  return change.area ? `${change.area}: ${what}` : what
}

function sharedWithFor(record: Pick<AnnotationRecord, 'sharedWith'>, guestId: string): string[] {
  const shared = record.sharedWith ?? []
  if (shared.includes(SHARED_WITH_ALL)) return [SHARED_WITH_ALL]
  return shared.includes(guestId) ? [guestId] : []
}

function withoutTheOffice(record: AnnotationRecord, guestId: string): AnnotationRecord {
  return {
    ...record,
    sharedWith: sharedWithFor(record, guestId),
    notes: (record.notes ?? []).filter((note) => note.personId === guestId),
    finding: null,
    findingGroupId: null,
    findingSubject: null,
    setAsideReason: null,
    setAsideNote: null,
    delegatedBy: null,
    delegatedAt: null,
    carriedFrom: null,
    carriedTo: null,
    replies: record.replies.map((reply) => ({ ...reply, addressesAgent: false })),
  }
}

function onlyTheChange(record: AnnotationRecord, guestId: string): AnnotationRecord {
  const found = record.kind === 'change'
  const summary = changeSummary(record.change)
  return {
    ...withoutTheOffice(record, guestId),
    kind: 'change',
    title: found ? (record.title ?? summary) : summary,
    body: found ? record.body : summary,
    mentions: [],
    basis: null,
    sharedWith: [],
    doneBy: null,
    doneAt: null,
    doneHow: null,
    doneIn: null,
    sentAt: null,
    authorKind: AGENT_KIND,
    status: found ? record.status : 'open',
    assigneeUserId: null,
    dueOn: null,
    createdBy: AGENT_KIND,
    updatedAt: record.createdAt,
    acceptedBy: null,
    closedBy: null,
    closedAt: null,
    replies: [],
    photos: [],
  }
}

const READ_ONLY = false

export function guestItemView(record: AnnotationRecord, context: GuestViewContext): AnnotationView | null {
  const { guestId, document, names } = context
  const sight = guestSight(record, guestId)
  if (sight === null) return null
  const seen = sight === 'item' ? withoutTheOffice(record, guestId) : onlyTheChange(record, guestId)
  return toView(seen, document, { userId: guestId }, READ_ONLY, names)
}

export function guestItems(records: readonly AnnotationRecord[], context: GuestViewContext): AnnotationView[] {
  return records.flatMap((record) => guestItemView(record, context) ?? [])
}

export function guestRoundView(review: ReviewRecord, guestId: string, records: readonly AnnotationRecord[]): ReviewView {
  const seen = records.filter((record) => guestSight(record, guestId) === 'item')
  const shown = new Set<string>([guestId])
  for (const record of seen) {
    for (const person of [raiserOf(record), holderOf(record)]) if (person) shown.add(person)
  }
  return {
    id: review.id,
    documentId: review.documentId,
    revisionNumber: review.revisionNumber,
    dueOn: review.dueOn,
    note: review.note,
    startedBy: review.startedBy,
    startedAt: review.startedAt.toISOString(),
    closedAt: review.closedAt ? review.closedAt.toISOString() : null,
    people: review.people
      .filter((person) => shown.has(person.personId))
      .map((person) => {
        const own = person.personId === guestId
        return {
          personId: person.personId,
          name: person.name,
          role: own || person.role !== 'responds' ? person.role : 'follows',
          label: person.label,
          external: person.external,
          response: own ? person.response : null,
          responseNote: own ? person.responseNote : null,
          respondedAt: own && person.respondedAt ? person.respondedAt.toISOString() : null,
        }
      }),
  }
}
