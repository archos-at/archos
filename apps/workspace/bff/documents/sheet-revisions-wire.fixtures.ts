import type { SheetRevision } from './sheet-revisions-wire'

export const sheetRevision = (number: number, over: Partial<SheetRevision> = {}): SheetRevision => {
  const uploadedAt = over.uploadedAt ?? '2026-12-11T07:00:00.000Z'
  return {
    versionId: `v${number}`,
    number,
    current: false,
    titleBlock: { code: null, issuedOn: null },
    uploadedBy: 'user_anna',
    uploadedByName: 'Anna Berger',
    uploadedAt,
    currentFrom: uploadedAt,
    note: null,
    review: null,
    brought: { changes: 0, correctionsDone: 0 },
    ...over,
  }
}
