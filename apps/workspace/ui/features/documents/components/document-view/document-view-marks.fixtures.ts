import { vi } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import type { SnapTargets } from '@/lib/drawing-tape/snap-wire'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'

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
  revisionNumber: 1,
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

export const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const TARGETS: SnapTargets = {
  documentId: 'doc-1',
  versionId: 'ver-1',
  page: 1,
  widthPt: 1000,
  heightPt: 1000,
  widthMm: 420,
  heightMm: 297,
  rotation: 0,
  scan: false,
  vertices: [],
  segments: [],
  totalSegments: 0,
  truncated: false,
  scales: [{ region: null, state: 'verified', source: 'calibration', metresPerShare: [10, 10], ratio: 100 }],
}

const READING: TapeMeasurement = {
  quantity: 'length',
  value: 3,
  unit: 'm',
  low: 2.98,
  high: 3.02,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  verdict: null,
  reasons: [],
  points: [],
}

export function serve(
  marks: AnnotationView[] | 'error',
  { canAnnotate = true, canMeasure = false, measureNeedsPdf = false, canCalibrate = null as boolean | null, scaled = true } = {}
) {
  const calls = { annotations: 0, measured: [] as unknown[] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/snap-targets')) return json({ targets: scaled ? TARGETS : { ...TARGETS, scales: [] } })
    if (canCalibrate !== null && url.includes('/calibrations')) {
      return json({ calibrations: [], nextCursor: null, versionId: '11111111-1111-4111-8111-111111111111', canCalibrate })
    }
    if (url.endsWith('/measure')) {
      calls.measured.push(JSON.parse(String(init?.body)))
      return json({ measurement: READING })
    }
    if (url.endsWith('/annotations')) {
      calls.annotations += 1
      if (marks === 'error') return json({ error: 'down' }, 500)
      return json({ annotations: marks, canAnnotate, canMeasure, measureNeedsPdf })
    }
    if (url.endsWith('/preview')) {
      return json(
        url.includes('img-')
          ? { url: 'https://example.test/diagram.png' }
          : { url: 'https://example.test/plan.pdf', contentType: 'application/pdf' }
      )
    }
    return json({}, 404)
  })
  return calls
}

export function media(matches: (query: string) => boolean) {
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia
}
export const phone = (query: string) => query.includes('40rem')
