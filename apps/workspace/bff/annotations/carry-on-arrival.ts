import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { ComparisonAnswer } from '@/lib/db/schema/revision-comparisons'
import { canWriteDocument } from '@/lib/documents/can-write'
import { isAssignable, PERSON } from './annotation-access'
import { announce, markEvent } from './annotation-events'
import { traceCarried } from './annotation-notifications'
import { replacingDocumentOf } from './carry'
import { landingOf, type CarriedPlace } from './carry-place'
import { carryInPlace, markCarryPlace } from './carry-repository'
import type { CarryPlace } from './carry-wire'
import { isMeasureShape } from './measure-shapes'
import { keepMentions } from './mentions'
import { passageOfRow } from './passage-wire'
import { AlreadyCarriedError, AnnotationLimitReachedError, carryAnnotationToDocument, listDocumentAnnotations, type AnnotationRecord } from './repository'
import { quotesStandingIn } from './standing-quotes'

export interface ComparedPage {
  page: number
  olderPage: number | null
  state: string
  answers: readonly ComparisonAnswer[]
}

export interface Arrival {
  newer: Document
  older: Document
  newerVersionId: string
  olderVersionId: string | null
}

type Landing = { place: CarriedPlace; carryPlace: CarryPlace }

const keptShare = (mark: AnnotationRecord, page: number): CarriedPlace => ({ page, x: mark.x, y: mark.y, w: mark.w, h: mark.h })

/** Where a pin lands on the newer Fassung: where the comparison placed it, else at its share of the paired page. */
export function arrivalPlace(mark: AnnotationRecord, pages: readonly ComparedPage[] | null): Landing {
  if (mark.anchor === 'passage') return { place: keptShare(mark, mark.page), carryPlace: 'placed' }
  if (!pages) return { place: keptShare(mark, mark.page), carryPlace: 'unchecked' }
  const pair = pages.find((page) => (page.olderPage ?? page.page) === mark.page)
  if (!pair) return { place: keptShare(mark, mark.page), carryPlace: 'sheet_gone' }
  const placed = pair.state === 'aligned' ? pair.answers.find((answer) => answer.annotationId === mark.id)?.placed : null
  return placed ? { place: landingOf(mark, placed), carryPlace: 'placed' } : { place: keptShare(mark, pair.page), carryPlace: 'unchecked' }
}

export function carriedOnArrival(mark: AnnotationRecord, arrival: Arrival): boolean {
  if (mark.status !== 'open' || mark.kind === 'change' || isMeasureShape(mark.shape) || mark.anchor === 'view') return false
  if (mark.delegatedBy || mark.carryDeclinedTo === arrival.newerVersionId) return false
  return arrival.newer.id !== arrival.older.id || (mark.versionId ?? null) !== arrival.newerVersionId
}

async function carryAcross(session: AuthorizedSession, arrival: Arrival, mark: AnnotationRecord, landing: Landing): Promise<string | null> {
  const assignee = mark.assigneeUserId && (await isAssignable(session, arrival.newer, mark.assigneeUserId)) ? mark.assigneeUserId : null
  const mentions = await keepMentions(session, arrival.newer, mark.body, mark.mentions, { agent: false, sharedWith: mark.sharedWith })
  const row = await carryAnnotationToDocument({
    organizationId: session.organizationId,
    source: mark,
    target: { documentId: arrival.newer.id, versionId: arrival.newerVersionId },
    values: { mentions, assigneeUserId: assignee },
    place: landing.place,
    closedBy: session.userId,
  })
  if (!row) return null
  await markCarryPlace(session.organizationId, row.id, landing.carryPlace)
  traceCarried(session, mark.id, arrival.newer, row, PERSON)
  return row.id
}

type Carried = { id: string; carryPlace: CarryPlace; verdict: ComparisonAnswer['state'] | null }

const verdictOf = (mark: AnnotationRecord, pages: readonly ComparedPage[] | null) =>
  pages?.flatMap((page) => page.answers).find((answer) => answer.annotationId === mark.id)?.state ?? null

async function carryOne(session: AuthorizedSession, arrival: Arrival, mark: AnnotationRecord, pages: readonly ComparedPage[] | null): Promise<Carried | null> {
  const fromThisPair = arrival.newer.id !== arrival.older.id || (mark.versionId ?? null) === arrival.olderVersionId
  const landing = arrivalPlace(mark, fromThisPair ? pages : null)
  const id =
    arrival.newer.id !== arrival.older.id
      ? await carryAcross(session, arrival, mark, landing)
      : (await carryInPlace(mark, arrival.newerVersionId, landing.place, landing.carryPlace)) ? mark.id : null
  return id ? { id, carryPlace: landing.carryPlace, verdict: verdictOf(mark, fromThisPair ? pages : null) } : null
}

async function withTheirWords(arrival: Arrival, marks: readonly AnnotationRecord[]): Promise<AnnotationRecord[]> {
  if (!marks.some((mark) => mark.anchor === 'passage')) return [...marks]
  const stands = await quotesStandingIn(arrival.newer, arrival.newerVersionId)
  return marks.filter((mark) => {
    const passage = passageOfRow(mark)
    return mark.anchor !== 'passage' || (passage !== null && stands(passage))
  })
}

async function newestOf(session: AuthorizedSession, arrival: Arrival): Promise<{ arrival: Arrival; sure: boolean } | null> {
  const newer = (await replacingDocumentOf(session, arrival.newer)) ?? arrival.newer
  const newerVersionId = newer.publishedVersionId ?? null
  if (!newerVersionId || !(await canWriteDocument(session, newer.id))) return null
  const sure = newer.id === arrival.newer.id && newerVersionId === arrival.newerVersionId
  return { arrival: { ...arrival, newer, newerVersionId }, sure }
}

/** Every open Anmerkung of the older Fassung goes on to the newer one, as a carry by the person the comparison ran for (ADR-0218). */
export async function carryOnArrival(session: AuthorizedSession, compared: Arrival, comparedPages: readonly ComparedPage[] | null): Promise<string[]> {
  const newest = await newestOf(session, compared)
  if (!newest) return []
  const { arrival } = newest
  const pages = newest.sure ? comparedPages : null
  const open = (await listDocumentAnnotations(session.organizationId, arrival.older.id)).filter((mark) => carriedOnArrival(mark, arrival))
  const marks = await withTheirWords(arrival, open)
  const carried: Carried[] = []
  for (const mark of marks) {
    const done = await carryOne(session, arrival, mark, pages).catch((error: unknown) => {
      if (error instanceof AlreadyCarriedError || error instanceof AnnotationLimitReachedError) return null
      throw error
    })
    if (done) carried.push(done)
  }
  if (carried.length === 0) return []
  const ids = carried.map((done) => done.id)
  announce(session, arrival.newer.id, ids, arrival.newer.id === arrival.older.id ? 'updated' : 'created', PERSON)
  if (arrival.newer.id !== arrival.older.id) announce(session, arrival.older.id, marks.map((mark) => mark.id), 'updated', PERSON)
  for (const done of carried) {
    const properties: Record<string, string> = { way: 'on_arrival', by: 'person', place: done.carryPlace }
    if (done.verdict) properties.verdict = done.verdict
    markEvent(session, 'annotation_carried', arrival.older.id, properties)
  }
  return ids
}
