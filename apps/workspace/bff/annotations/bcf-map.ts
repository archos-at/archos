import { createHash } from 'node:crypto'
import type { AnnotationStatus, PersonKind } from './types'
import { MAX_ANNOTATION_BODY, MAX_ANNOTATION_TITLE } from './types'

export const TOPIC_TYPE_OF: Record<PersonKind | 'change', string> = {
  hint: 'Hint',
  question: 'Question',
  defect: 'Defect',
  change: 'Change',
}

export const TOPIC_STATUS_OF: Record<Exclude<AnnotationStatus, 'proposed'>, string> = {
  open: 'Open',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
}

export const OUR_TOPIC_TYPES = Object.values(TOPIC_TYPE_OF).filter((type) => type !== 'Change')
export const OUR_TOPIC_STATUSES = Object.values(TOPIC_STATUS_OF)

const word = (value: string | null): string => (value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '')

const DEFECT_WORDS = new Set(['defect', 'issue', 'error', 'clash', 'fault', 'problem', 'bug', 'warning', 'critical', 'collision'])
const QUESTION_WORDS = new Set(['question', 'request', 'rfi', 'inquiry', 'query', 'clarification'])
const HINT_WORDS = new Set(['hint', 'remark', 'comment', 'info', 'information', 'note', 'suggestion', 'idea'])

export interface Mapped<T> {
  value: T
  exact: boolean
}

export function kindOf(topicType: string | null): Mapped<PersonKind> {
  const said = word(topicType)
  if (!said) return { value: 'hint', exact: true }
  if (said === 'hint' || said === 'question' || said === 'defect') return { value: said, exact: true }
  if (DEFECT_WORDS.has(said)) return { value: 'defect', exact: false }
  if (QUESTION_WORDS.has(said)) return { value: 'question', exact: false }
  if (HINT_WORDS.has(said)) return { value: 'hint', exact: false }
  return { value: 'hint', exact: false }
}

const RESOLVED_WORDS = new Set(['resolved', 'closed', 'done', 'fixed', 'completed', 'complete', 'solved', 'approved'])
const DISMISSED_WORDS = new Set(['dismissed', 'rejected', 'invalid', 'wontfix', 'cancelled', 'canceled', 'void', 'ignored'])
const OPEN_WORDS = new Set(['open', 'active', 'new', 'inprogress', 'reopened', 'assigned', 'pending'])

export function statusOf(topicStatus: string | null): Mapped<Exclude<AnnotationStatus, 'proposed'>> {
  const said = word(topicStatus)
  if (!said) return { value: 'open', exact: true }
  if (said === 'open' || said === 'resolved' || said === 'dismissed') return { value: said, exact: true }
  if (RESOLVED_WORDS.has(said)) return { value: 'resolved', exact: false }
  if (DISMISSED_WORDS.has(said)) return { value: 'dismissed', exact: false }
  if (OPEN_WORDS.has(said)) return { value: 'open', exact: false }
  return { value: 'open', exact: false }
}

export function clip(text: string, max: number): { text: string; cut: boolean } {
  const trimmed = text.trim()
  if (trimmed.length <= max) return { text: trimmed, cut: false }
  return { text: `${trimmed.slice(0, max - 1).trimEnd()}…`, cut: true }
}

/** A topic's words as a mark's title and body. A description that starts with the title, as ours does, is the body. */
export function textOf(title: string | null, description: string | null, untitled: string): { title: string | null; body: string; cut: boolean } {
  const heading = title?.trim() || null
  const said = description?.trim() || null
  const clippedTitle = heading ? clip(heading, MAX_ANNOTATION_TITLE) : null
  const bodySource = said ?? heading ?? untitled
  const body = clip(bodySource, MAX_ANNOTATION_BODY)
  const titleIsBody = heading !== null && said !== null && said.startsWith(heading)
  return {
    title: heading && said && !titleIsBody ? (clippedTitle?.text ?? null) : null,
    body: body.text,
    cut: body.cut || Boolean(clippedTitle?.cut),
  }
}

export function titleOf(mark: { title: string | null; body: string }): string {
  if (mark.title?.trim()) return mark.title.trim()
  const first = mark.body.split('\n').find((line) => line.trim()) ?? mark.body
  return clip(first, 120).text
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const GUID_NAMESPACE = Buffer.from('6c1f0b2e9d4a4c7e8b3f5a2d1e0c9b8a', 'hex')

/** A file's Guid as the uuid we keep: lowercase, and a writer's non-uuid name mapped to a UUIDv5 of it. */
export function topicKey(guid: string): string {
  const trimmed = guid.trim()
  if (UUID.test(trimmed)) return trimmed.toLowerCase()
  const hash = createHash('sha1').update(GUID_NAMESPACE).update(trimmed, 'utf8').digest()
  const bytes = Uint8Array.from(hash.subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Buffer.from(bytes).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function isCalendarDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** A `DueDate` as the calendar day it falls on in the office's time zone; null when unreadable or no real day. */
export function dueOnOf(dueDate: string | null, timeZone: string): string | null {
  if (!dueDate?.trim()) return null
  const value = dueDate.trim()
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (day && !isCalendarDay(Number(day[1]), Number(day[2]), Number(day[3]))) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value)
  const parsed = new Date(hasZone ? value : `${value}Z`)
  if (Number.isNaN(parsed.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(parsed)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
