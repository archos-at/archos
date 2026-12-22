import type { ChangeView, ComparisonView, RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'

export const comparisonRow = (page: number, fields: Partial<ComparisonView> = {}): ComparisonView => ({
  id: `cmp-${page}`,
  page,
  state: 'aligned',
  reasons: [],
  alignedBy: 'texts',
  pickedBy: null,
  matrix: [1, 0, 0, 1, 0, 0],
  anchors: 12,
  grid: [],
  maxDeviationMm: 0.4,
  detectsFromMm: 1,
  scale: 100,
  titleBlockExcluded: true,
  notCompared: [],
  differences: 0,
  leftOut: 0,
  comparedAt: '2026-12-11T08:00:00.000Z',
  olderDocumentId: 'doc-older',
  olderVersionId: 'ver-older',
  olderPage: page,
  declared: { box: { x: 0.8, y: 0.85, w: 0.18, h: 0.12 }, index: { before: 'A', after: 'B' }, lines: [] },
  ...fields,
})

export const changeRow = (id: string, fields: Partial<ChangeView> = {}): ChangeView => ({
  id,
  comparisonId: 'cmp-1',
  page: 1,
  olderPage: 1,
  foundAt: 0,
  kind: 'changed',
  guard: null,
  area: null,
  words: 'Tür 80 → 90 cm',
  wordsBy: 'rule',
  newerBox: { x: 0.4, y: 0.3, w: 0.05, h: 0.04 },
  olderBox: { x: 0.4, y: 0.3, w: 0.05, h: 0.04 },
  figures: [{ kind: 'changed', before: '80', after: '90' }],
  shiftMm: null,
  inkBefore: [[4000, 3000, 4500, 3000]],
  annotationId: null,
  ...fields,
})

export const changesResponse = (
  comparisons: ComparisonView[],
  changes: ChangeView[],
  fields: Partial<RevisionChangesResponse> = {}
): RevisionChangesResponse => ({
  status: 'compared',
  askAgainInSeconds: null,
  unlisted: 0,
  pagesCut: false,
  comparisons,
  changes,
  answers: [],
  revision: { number: 2, olderNumber: 1, uploadedBy: 'user_lena', uploadedByName: 'Lena Wagner', uploadedAt: '2026-12-11T07:00:00.000Z' },
  bulkNotes: [],
  ...fields,
})
