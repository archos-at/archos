/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend' }))
vi.mock('@/lib/documents/revision-compare-service', () => ({ postToBackend: vi.fn() }))
vi.mock('@/lib/documents/can-write', () => ({ canWriteDocument: vi.fn(async () => true) }))
vi.mock('./annotation-access', () => ({ PERSON: { kind: 'person' }, isAssignable: vi.fn(async () => true) }))
vi.mock('./annotation-events', () => ({ announce: vi.fn(), markEvent: vi.fn() }))
vi.mock('./annotation-notifications', () => ({ traceCarried: vi.fn() }))
vi.mock('./carry', () => ({ replacingDocumentOf: vi.fn(async () => null) }))
vi.mock('./carry-repository', () => ({ carryInPlace: vi.fn(async () => true), markCarryPlace: vi.fn() }))
vi.mock('./mentions', () => ({ keepMentions: vi.fn(async () => []) }))
vi.mock('./repository', () => ({
  AlreadyCarriedError: class extends Error {},
  AnnotationLimitReachedError: class extends Error {},
  carryAnnotationToDocument: vi.fn(async () => ({ id: 'ann_on_d' })),
  listDocumentAnnotations: vi.fn(),
}))

vi.mock('./standing-quotes', () => ({ quotesStandingIn: vi.fn(async () => (passage: { exact: string }) => passage.exact === 'Die Tür ist breit') }))

import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { canWriteDocument } from '@/lib/documents/can-write'
import { markEvent } from './annotation-events'
import { traceCarried } from './annotation-notifications'
import { replacingDocumentOf } from './carry'
import { arrivalPlace, carriedOnArrival, carryOnArrival, type Arrival, type ComparedPage } from './carry-on-arrival'
import { carryInPlace, markCarryPlace } from './carry-repository'
import { carryAnnotationToDocument, listDocumentAnnotations, type AnnotationRecord } from './repository'
import { quotesStandingIn } from './standing-quotes'

const SESSION = { userId: 'anna', organizationId: 'org-1' } as AuthorizedSession
const doc = (id: string, publishedVersionId: string) => ({ id, publishedVersionId }) as Document
const B = doc('doc_b', 'v4')
const ARRIVAL: Arrival = { newer: B, older: B, newerVersionId: 'v4', olderVersionId: 'v3' }
const MARK = {
  id: 'ann_7',
  documentId: 'doc_b',
  versionId: 'v3',
  status: 'open',
  kind: 'defect',
  shape: 'region',
  anchor: 'page',
  delegatedBy: null,
  carryDeclinedTo: null,
  page: 2,
  x: 0.1,
  y: 0.2,
  w: 0.05,
  h: 0.05,
} as unknown as AnnotationRecord
const placed = { page: 3, x: 0.3, y: 0.4, w: 0.06, h: 0.06 }
const aligned: ComparedPage = { page: 3, olderPage: 2, state: 'aligned', answers: [{ annotationId: 'ann_7', state: 'changed_here', placed }] }

const onWords = (id: string, passageExact: string, change: object = {}) =>
  ({ ...MARK, id, page: 1, x: 0.5, y: 0.5, w: null, h: null, shape: 'point', anchor: 'passage', passageExact, passagePrefix: null, passageSuffix: null, ...change }) as unknown as AnnotationRecord

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listDocumentAnnotations).mockResolvedValue([MARK])
})

describe('where an Anmerkung lands on the newer Fassung', () => {
  it('goes where the comparison placed it, on the page paired with its own', () => {
    expect(arrivalPlace(MARK, [aligned])).toEqual({ place: placed, carryPlace: 'placed' })
  })

  it('keeps its share of the paired page, unchecked, when the page did not align or nobody answered it', () => {
    const kept = { place: { page: 3, x: 0.1, y: 0.2, w: 0.05, h: 0.05 }, carryPlace: 'unchecked' }
    expect(arrivalPlace(MARK, [{ ...aligned, state: 'failed' }])).toEqual(kept)
    expect(arrivalPlace(MARK, [{ ...aligned, answers: [] }])).toEqual(kept)
  })

  it('says the sheet went when no newer page pairs with its page, and unchecked when nothing was compared', () => {
    expect(arrivalPlace(MARK, [{ ...aligned, olderPage: 5 }]).carryPlace).toBe('sheet_gone')
    expect(arrivalPlace(MARK, null)).toEqual({ place: { page: 2, x: 0.1, y: 0.2, w: 0.05, h: 0.05 }, carryPlace: 'unchecked' })
  })
})

describe('which Anmerkungen go on', () => {
  it.each([
    ['closed', { status: 'resolved' }],
    ['a change', { kind: 'change' }],
    ['a measurement', { shape: 'line' }],
    ['on a model view', { anchor: 'view' }],
    ['with the agent', { delegatedBy: 'anna' }],
    ['taken back from this Fassung before', { carryDeclinedTo: 'v4' }],
    ['already on it', { versionId: 'v4' }],
  ])('leaves one %s', (_, change) => {
    expect(carriedOnArrival({ ...MARK, ...change } as AnnotationRecord, ARRIVAL)).toBe(false)
  })
})

describe('carrying on arrival', () => {
  it('moves each open Anmerkung in place to where the comparison placed it, and counts the place and the verdict', async () => {
    expect(await carryOnArrival(SESSION, ARRIVAL, [aligned])).toEqual(['ann_7'])

    expect(carryInPlace).toHaveBeenCalledWith(MARK, 'v4', placed, 'placed')
    expect(markEvent).toHaveBeenCalledWith(SESSION, 'annotation_carried', 'doc_b', {
      way: 'on_arrival',
      by: 'person',
      place: 'placed',
      verdict: 'changed_here',
    })
  })

  it('carries to the newest document when another link came in between, and leaves the place unchecked', async () => {
    const D = doc('doc_d', 'v1')
    vi.mocked(replacingDocumentOf).mockResolvedValueOnce(D)

    expect(await carryOnArrival(SESSION, ARRIVAL, [aligned])).toEqual(['ann_on_d'])

    expect(vi.mocked(carryAnnotationToDocument).mock.calls[0][0]).toMatchObject({
      target: { documentId: 'doc_d', versionId: 'v1' },
      place: { page: 2, x: 0.1, y: 0.2 },
    })
    expect(markCarryPlace).toHaveBeenCalledWith('org-1', 'ann_on_d', 'unchecked')
  })

  it('asks the people of the carried Anmerkung again on the newer document, as a carry by hand does', async () => {
    const C = doc('doc_c', 'v1')
    const copy = { id: 'ann_on_c', assigneeUserId: 'jakob' } as unknown as AnnotationRecord
    vi.mocked(carryAnnotationToDocument).mockResolvedValueOnce(copy)

    await carryOnArrival(SESSION, { ...ARRIVAL, newer: C, newerVersionId: 'v1' }, [aligned])

    expect(traceCarried).toHaveBeenCalledExactlyOnceWith(SESSION, 'ann_7', C, copy, { kind: 'person' })
  })

  it('carries nothing for a person who may not write the newer document', async () => {
    vi.mocked(canWriteDocument).mockResolvedValueOnce(false)

    expect(await carryOnArrival(SESSION, ARRIVAL, [aligned])).toEqual([])
    expect(carryInPlace).not.toHaveBeenCalled()
  })

  it('moves a mark on words along when its words stand in the newer text, and leaves the others where they are', async () => {
    const standing = onWords('ann_8', 'Die Tür ist breit')
    vi.mocked(listDocumentAnnotations).mockResolvedValue([standing, onWords('ann_9', 'Die Tür ist schmal'), onWords('ann_10', 'Die Tür ist breit', { status: 'resolved' })])

    expect(await carryOnArrival(SESSION, ARRIVAL, null)).toEqual(['ann_8'])

    expect(quotesStandingIn).toHaveBeenCalledWith(B, 'v4')
    expect(carryInPlace).toHaveBeenCalledTimes(1)
    expect(carryInPlace).toHaveBeenCalledWith(standing, 'v4', { page: 1, x: 0.5, y: 0.5, w: null, h: null }, 'placed')
  })

  it('takes a mark on words to the text that replaces its document, its place sure', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([onWords('ann_8', 'Die Tür ist breit')])
    const C = doc('doc_c', 'v1')

    expect(await carryOnArrival(SESSION, { ...ARRIVAL, newer: C, newerVersionId: 'v1' }, null)).toEqual(['ann_on_d'])

    expect(quotesStandingIn).toHaveBeenCalledWith(C, 'v1')
    expect(markCarryPlace).toHaveBeenCalledWith('org-1', 'ann_on_d', 'placed')
  })

  it('does not read the newer file when no mark stands on words', async () => {
    await carryOnArrival(SESSION, ARRIVAL, [aligned])

    expect(quotesStandingIn).not.toHaveBeenCalled()
  })
})
