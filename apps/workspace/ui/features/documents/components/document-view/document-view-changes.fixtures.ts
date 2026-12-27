import { vi } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import type { RevisionQuestion, RevisionQuestionAnswer } from '@/lib/documents/document-wire'
import { EMPTY_REVISION_LINKS } from '@/lib/documents/revision-links'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { sheetRevision } from '@/lib/documents/sheet-revisions-wire.fixtures'
import { roomTotals } from '@/lib/document-rooms/room-facts'
import type { RoomPageView } from '@/lib/document-rooms/wire'
import type { RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { mockFile } from './document-view.fixtures'

export const PLAN = { ...mockFile, revisionFacts: { title: 'EG', scale: '1:100', revision: 'B' } }

export const LINKED: RevisionQuestionAnswer = {
  answer: 'yes',
  answered: [{ newerId: 'doc-1', olderId: 'doc-older' }],
  skipped: [],
  revisions: [
    { id: 'doc-1', revision: { ...EMPTY_REVISION_LINKS, supersedes: [{ id: 'doc-older', filename: 'EG_Index_A.pdf' }] } },
    { id: 'doc-older', revision: { ...EMPTY_REVISION_LINKS, supersededBy: { id: 'doc-1', filename: 'plan.pdf' } } },
  ],
}

export const mark = (overrides: Partial<AnnotationView> = {}): AnnotationView => ({
  id: 'ann-1',
  documentId: 'doc-1',
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.25,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Tür ohne Feuerwiderstandsklasse',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 2,
  onCurrentRevision: true,
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: true,
  ...overrides,
})

export const sheet = (number: number, code: string, current: boolean): SheetRevision =>
  sheetRevision(number, { versionId: `ver-${number}`, current, titleBlock: { code, issuedOn: null }, uploadedBy: 'user_lena', uploadedByName: 'Lena Wagner' })

export const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

export const THREE = changesResponse(
  [comparisonRow(1), comparisonRow(2, { id: 'cmp-2' })],
  [
    changeRow('chg-door'),
    changeRow('chg-fire', {
      foundAt: 1,
      guard: 'fire_rating',
      words: 'T30 → T90',
      newerBox: { x: 0.6, y: 0.5, w: 0.05, h: 0.05 },
    }),
    changeRow('chg-wall', { comparisonId: 'cmp-2', page: 2, olderPage: 2, words: 'Wand verschoben 12 cm', shiftMm: { x: 120, y: 0 } }),
  ]
)

export function serve({
  marks = [] as AnnotationView[],
  changes = THREE as RevisionChangesResponse,
  question = null as RevisionQuestion | null,
  answer = LINKED as RevisionQuestionAnswer,
  canAnnotate = true,
  rooms = [] as RoomPageView[],
  route = (() => null) as (url: string, method: string, body?: string) => Promise<Response> | null,
} = {}) {
  const calls = { patched: [] as Array<{ url: string; body: unknown }>, answered: [] as unknown[], changesRead: 0, questionReads: 0 }
  let asked = question
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const routed = route(url, method, typeof init?.body === 'string' ? init.body : undefined)
    if (routed) return routed
    if (url.includes('/review/changes')) {
      calls.changesRead += 1
      return json(changes)
    }
    if (url.includes('/revision-question')) {
      if (method === 'POST') {
        calls.answered.push(JSON.parse(String(init?.body)))
        if (answer.answered.length > 0) asked = null
        return json(answer)
      }
      calls.questionReads += 1
      return json({ question: asked })
    }
    if (url.includes('/documents/doc-1/revisions')) {
      return json({ documentId: 'doc-1', revisions: [sheet(2, 'B', true), sheet(1, 'A', false)], nextCursor: null })
    }
    if (url.includes('/annotations/') && method === 'PATCH') {
      calls.patched.push({ url, body: JSON.parse(String(init?.body)) })
      const id = url.split('/annotations/')[1]?.split(/[/?]/)[0] ?? ''
      const before = marks.find((one) => one.id === id) ?? mark({ id })
      return json({ annotation: { ...before, canUndoCarry: false, carryPlace: null, onCurrentRevision: false } })
    }
    if (url.includes('/calibrations')) return json({ calibrations: [], nextCursor: null, versionId: 'ver-1', canCalibrate: true })
    if (url.includes('/rooms')) return json({ versionId: 'ver-1', nextCursor: null, canCorrect: true, pages: rooms, totals: roomTotals(rooms) })
    if (url.endsWith('/annotations')) return json({ annotations: marks, canAnnotate, canMeasure: true })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  return calls
}

export const QUESTION: RevisionQuestion = {
  older: { id: 'doc-older', filename: 'EG_Index_A.pdf' },
  basis: 'title_block',
  reason: 'Gleiche Plannummer',
  doubts: [],
  reversible: false,
  series: [{ number: '201', title: 'Grundriss EG', count: 2, newest: { id: 'doc-1', filename: 'EG_Index_B.pdf', index: 'B' } }],
  sheets: [{ newerId: 'doc-1', olderId: 'doc-older' }],
}
