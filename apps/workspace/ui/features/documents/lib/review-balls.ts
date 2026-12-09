import { isAgentKind } from '@/lib/agent-kind'
import { sitePhotoProposalOf } from '@/lib/annotations/site-photo-verdicts'
import { isLive, isMeasurement, type AnnotationView } from '@/lib/annotations/types'
import type { ReviewRole } from '@/lib/drawing-reviews/roles'
import { isGuestId, type ReviewPersonView } from '@/lib/drawing-reviews/wire'

export type BallKey = 'you' | 'note' | 'office' | 'unassigned' | 'closed' | `person:${string}`

export interface BallReader {
  me: string | null
  canDecide: boolean
}

export interface BallPerson {
  userId: string
  name: string
  label?: string | null
  does?: ReviewRole | null
  external?: boolean
}

export interface BallGroup {
  key: BallKey
  person: BallPerson | null
  marks: AnnotationView[]
  /** A response to the revision this person still owes: a ball too, counted in the group. */
  response: boolean
  /** Changes this person has not noted yet. */
  toNote: number
}

export interface Balls {
  /** Live work, one group per holder: the reader first, then what the reader has to note, then each person in the order they first hold one, then nobody, then the office. */
  groups: BallGroup[]
  closed: BallGroup | null
  also: BallPerson[]
}

export interface BallReview {
  people: readonly Pick<ReviewPersonView, 'personId' | 'name' | 'role' | 'label' | 'external' | 'response'>[]
}

type Held = Pick<AnnotationView, 'status' | 'shape' | 'assigneeUserId'> &
  Partial<Pick<AnnotationView, 'kind' | 'authorKind' | 'createdBy' | 'sentAt' | 'acceptedBy' | 'notedBy' | 'sitePhotos'>>

export const looksFixedOnPhoto = (annotation: Held) => sitePhotoProposalOf({ status: annotation.status, canEdit: true, sitePhotos: annotation.sitePhotos })

export const raiserOf = (annotation: { authorKind?: AnnotationView['authorKind']; createdBy?: string; acceptedBy?: string | null }): string | null =>
  annotation.authorKind && isAgentKind(annotation.authorKind) ? (annotation.acceptedBy ?? null) : (annotation.createdBy ?? null)

export const isChange = (annotation: Partial<Pick<AnnotationView, 'kind'>>): boolean => annotation.kind === 'change'

export const hasNoted = (annotation: Partial<Pick<AnnotationView, 'notedBy'>>, personId: string | null): boolean =>
  personId !== null && (annotation.notedBy ?? []).some((note) => note.personId === personId)

export function holderOf(annotation: Held): string | null {
  if (annotation.status !== 'open' || isChange(annotation)) return null
  if (annotation.sentAt) return raiserOf(annotation)
  if (looksFixedOnPhoto(annotation)) return raiserOf(annotation) ?? annotation.assigneeUserId
  return annotation.assigneeUserId
}

export function ballOf(annotation: Held, reader: BallReader): BallKey | null {
  if (isMeasurement(annotation)) return null
  if (isChange(annotation)) return hasNoted(annotation, reader.me) ? null : 'note'
  if (!isLive(annotation)) return 'closed'
  if (annotation.status === 'proposed') return reader.canDecide ? 'you' : 'office'
  const holder = holderOf(annotation)
  if (holder === null) return 'unassigned'
  if (holder === reader.me) return 'you'
  if (reader.me && isGuestId(reader.me) && !isGuestId(holder)) return 'office'
  return `person:${holder}`
}

export const waitsOn = (annotation: Held, reader: BallReader): boolean => {
  const key = ballOf(annotation, reader)
  return key === 'you' || key === 'note'
}

export type NextStep = 'note' | 'accept' | 'confirm' | 'send' | 'done' | 'resolve'

export function nextStepOf(annotation: AnnotationView, reader: BallReader): NextStep | null {
  if (isMeasurement(annotation)) return null
  if (isChange(annotation)) return hasNoted(annotation, reader.me) ? null : 'note'
  if (annotation.status === 'proposed') return reader.canDecide && annotation.canEdit ? 'accept' : null
  if (annotation.status !== 'open') return null
  const raiser = raiserOf(annotation)
  if (annotation.sentAt) return raiser === reader.me ? 'confirm' : null
  if (annotation.doneAt && annotation.doneBy === reader.me && raiser !== null && raiser !== reader.me) return 'send'
  if (!annotation.doneAt && holderOf(annotation) === reader.me && raiser !== reader.me && annotation.kind !== 'question') return 'done'
  return annotation.canEdit ? 'resolve' : null
}

export const foundByAgent = (annotation: Pick<AnnotationView, 'authorKind'> & { acceptedBy?: string | null }): boolean =>
  isAgentKind(annotation.authorKind) && !annotation.acceptedBy

export const raisedBy = (
  annotation: Pick<AnnotationView, 'authorKind' | 'createdBy' | 'createdByName'> & { acceptedBy?: string | null; acceptedByName?: string | null },
): { userId: string; name: string | null } | null =>
  isAgentKind(annotation.authorKind)
    ? annotation.acceptedBy
      ? { userId: annotation.acceptedBy, name: annotation.acceptedByName ?? null }
      : null
    : { userId: annotation.createdBy, name: annotation.createdByName }

type Member = BallReview['people'][number]

const asPerson = (userId: string, name: string, member: Member | undefined): BallPerson => ({
  userId,
  name,
  label: member?.label ?? null,
  does: member?.role ?? null,
  external: member?.external ?? false,
})

export const roleOf = (person: Pick<BallPerson, 'label' | 'does'>): { label: string } | { does: 'drafts' | 'follows' } | null =>
  person.label ? { label: person.label } : person.does === 'drafts' || person.does === 'follows' ? { does: person.does } : null

const TAIL: Record<'unassigned' | 'office', number> = { unassigned: 1, office: 2 }

export function ballGroups(annotations: readonly AnnotationView[], reader: BallReader, review: BallReview | null = null): Balls {
  const byKey = new Map<BallKey, BallGroup>()
  const closed: AnnotationView[] = []
  const people = new Map<string, string>()
  const name = (userId: string, given: string | null) => {
    if ((people.get(userId) ?? userId) === userId) people.set(userId, given?.trim() || userId)
  }
  for (const person of review?.people ?? []) people.set(person.personId, person.name)
  const groupOf = (key: BallKey) => {
    const group = byKey.get(key) ?? { key, person: null, marks: [], response: false, toNote: 0 }
    byKey.set(key, group)
    return group
  }
  for (const annotation of annotations) {
    if (!isAgentKind(annotation.authorKind)) name(annotation.createdBy, annotation.createdByName)
    if (annotation.assigneeUserId) name(annotation.assigneeUserId, annotation.assigneeName)
    const key = ballOf(annotation, reader)
    if (key === null) continue
    if (key === 'closed') {
      closed.push(annotation)
      continue
    }
    groupOf(key).marks.push(annotation)
  }
  for (const person of review?.people ?? []) {
    if (person.role !== 'responds' || person.response) continue
    groupOf(person.personId === reader.me ? 'you' : `person:${person.personId}`).response = true
  }
  const changes = annotations.filter(isChange)
  const rank = (key: BallKey) => (key === 'you' ? -2 : key === 'note' ? -1 : key === 'unassigned' || key === 'office' ? TAIL[key] : 0)
  const inReview = new Map((review?.people ?? []).map((person) => [person.personId, person]))
  const groups = [...byKey.values()]
    .map((group) => {
      if (!group.key.startsWith('person:')) return group
      const userId = group.key.slice('person:'.length)
      const member = inReview.get(userId)
      const toNote = member && member.role !== 'drafts' ? changes.filter((change) => !hasNoted(change, userId)).length : 0
      return { ...group, person: asPerson(userId, people.get(userId) ?? userId, member), toNote }
    })
    .sort((a, b) => rank(a.key) - rank(b.key))
  const holding = new Set(groups.flatMap((group) => (group.person ? [group.person.userId] : [])))
  const also = [...people.entries()]
    .filter(([userId]) => userId !== reader.me && !holding.has(userId) && (!review || inReview.has(userId)))
    .map(([userId, label]) => asPerson(userId, label, inReview.get(userId)))
  return {
    groups,
    closed: closed.length > 0 ? { key: 'closed', person: null, marks: closed, response: false, toNote: 0 } : null,
    also,
  }
}

export const ballCount = (group: Pick<BallGroup, 'marks' | 'response'>): number => group.marks.length + (group.response ? 1 : 0)

export function restingFocus(balls: Pick<Balls, 'groups'>): BallKey | null {
  return balls.groups.find((group) => group.key === 'you')?.key ?? balls.groups[0]?.key ?? null
}

export const focusDots = (focus: BallKey | null): boolean => focus === 'closed' || (focus?.startsWith('person:') ?? false)
