// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getDb: () => { throw new Error('no database in this spec') } }))

const {
  groundingBlock,
  groundingViewOf,
  snapshotViewOf,
  planDocumentsOf,
  newerThanSnapshot,
  pinnedSnapshot,
  requireGroundingReadable,
  snapshotOf,
} = await import('./grounding-store')
type ReadableDocument = import('./grounding-store').ReadableDocument

const DOC_A = '00000000-0000-4000-8000-00000000000a'
const DOC_B = '00000000-0000-4000-8000-00000000000b'
const SHELF = '00000000-0000-4000-8000-00000000000c'

const version = (id: string, label: string) => ({
  versionId: id,
  versionNumber: 3,
  versionLabel: label,
  versionAt: '2026-12-01T08:00:00.000Z',
})

const readable = (entries: [string, Partial<ReadableDocument>][]): Map<string, ReadableDocument> =>
  new Map(
    entries.map(([id, doc]) => [
      id,
      { documentId: id, name: `file-${id.slice(-1)}`, scope: 'project', projectId: 'p1', folderId: null, current: null, ...doc },
    ]),
  )

const grounding = {
  documents: [
    { documentId: DOC_A, name: 'Raumliste_V3.xlsx' },
    { documentId: DOC_B, name: 'Raumliste_V4.pdf' },
  ],
  guidelines: [
    { kind: 'norm' as const, id: 'norm-1', label: 'Norm 1' },
    { kind: 'document' as const, id: SHELF, label: 'Büro-Richtlinie' },
  ],
}

describe('which files a task may name', () => {
  test('files of this project and a guideline from the office shelf are accepted', () => {
    const docs = readable([
      [DOC_A, {}],
      [DOC_B, {}],
      [SHELF, { scope: 'office_shelf', projectId: null }],
    ])
    expect(() => requireGroundingReadable(grounding, docs, 'p1')).not.toThrow()
  })

  test('a file the person cannot read, or of another project, is refused by name', () => {
    const docs = readable([
      [DOC_A, { projectId: 'p2' }],
      [SHELF, { scope: 'office_shelf', projectId: null }],
    ])
    expect(() => requireGroundingReadable(grounding, docs, 'p1')).toThrow(/Raumliste_V3\.xlsx, Raumliste_V4\.pdf/)
  })

  test('a project file given as the office guideline is refused', () => {
    const docs = readable([
      [DOC_A, {}],
      [DOC_B, {}],
      [SHELF, {}],
    ])
    expect(() => requireGroundingReadable(grounding, docs, 'p1')).toThrow(/Büro-Richtlinie/)
  })
})

describe('the versions a run reads', () => {
  const docs = readable([
    [DOC_A, { name: 'Raumliste_V3.xlsx', current: version('va1', 'Index C') }],
    [DOC_B, { name: 'Raumliste_V4.pdf', current: version('vb1', 'V3') }],
    [SHELF, { scope: 'office_shelf', projectId: null, current: version('vs1', 'V1') }],
  ])

  test('the snapshot freezes each file at its current version, and the office guideline too', () => {
    const snapshot = snapshotOf(grounding, docs)
    expect(snapshot?.documents.map((doc) => [doc.name, doc.versionId, doc.versionLabel])).toEqual([
      ['Raumliste_V3.xlsx', 'va1', 'Index C'],
      ['Raumliste_V4.pdf', 'vb1', 'V3'],
    ])
    expect(snapshot?.guidelines[1]).toMatchObject({ id: SHELF, versionId: 'vs1', versionLabel: 'V1' })
    expect(snapshot?.guidelines[0]).toEqual({ kind: 'norm', id: 'norm-1', label: 'Norm 1' })
  })

  test('a file the person can no longer read drops out of the snapshot', () => {
    const snapshot = snapshotOf(grounding, readable([[DOC_A, { current: version('va1', 'Index C') }]]))
    expect(snapshot?.documents.map((doc) => doc.documentId)).toEqual([DOC_A])
  })

  test('the task view and the run view name no file or office guideline the reader may not open, only how many', () => {
    const mine = readable([[DOC_A, { current: version('va1', 'Index C') }]])
    const stored = snapshotOf(grounding, docs)
    for (const view of [groundingViewOf(grounding, mine), snapshotViewOf(stored, mine)]) {
      expect(view?.documents.map((doc) => doc.documentId)).toEqual([DOC_A])
      expect(view?.guidelines.map((guideline) => guideline.id)).toEqual(['norm-1'])
      expect(view?.hiddenDocuments).toBe(2)
      for (const secret of ['Raumliste_V4', 'Büro-Richtlinie', DOC_B, SHELF, 'vb1', 'vs1']) {
        expect(JSON.stringify(view)).not.toContain(secret)
      }
    }
    expect(groundingViewOf(grounding, docs)).not.toHaveProperty('hiddenDocuments')
  })

  test('the task view shows each file with the version current now', () => {
    const view = groundingViewOf(grounding, docs)
    expect(view?.documents[0].current?.versionLabel).toBe('Index C')
  })

  test('repeating a run keeps the versions it read, and names the files that are newer now', () => {
    const read = snapshotOf(grounding, docs)!
    const now = readable([
      [DOC_A, { name: 'Raumliste_V3.xlsx', current: version('va2', 'Index D') }],
      [DOC_B, { name: 'Raumliste_V4.pdf', current: version('vb1', 'V3') }],
      [SHELF, { scope: 'office_shelf', projectId: null, current: version('vs1', 'V1') }],
    ])
    const pinned = pinnedSnapshot(read, now, { runId: 'r1', runAt: '2026-12-01T09:00:00.000Z' })
    expect(pinned.documents.map((doc) => doc.versionId)).toEqual(['va1', 'vb1'])
    expect(pinned.pinnedFrom).toEqual({ runId: 'r1', runAt: '2026-12-01T09:00:00.000Z' })
    expect(newerThanSnapshot(pinned, now)).toEqual([
      { documentId: DOC_A, name: 'Raumliste_V3.xlsx', read: 'Index C', now: 'Index D' },
    ])
  })

  test('repeating a repeat keeps the first date, and drops files the person can no longer read', () => {
    const read = { ...snapshotOf(grounding, docs)!, pinnedFrom: { runId: 'r0', runAt: '2026-11-20T09:00:00.000Z' } }
    const pinned = pinnedSnapshot(read, readable([[DOC_A, { current: version('va1', 'Index C') }]]), {
      runId: 'r1',
      runAt: '2026-12-01T09:00:00.000Z',
    })
    expect(pinned.pinnedFrom?.runId).toBe('r0')
    expect(pinned.documents.map((doc) => doc.documentId)).toEqual([DOC_A])
    expect(pinned.guidelines.map((g) => g.id)).toEqual(['norm-1'])
  })

  test('the same versions are nothing newer', () => {
    expect(newerThanSnapshot(snapshotOf(grounding, docs)!, docs)).toEqual([])
  })
})

describe('what the agent is told', () => {
  test('the basis block lists every file with its version and every guideline, and binds the agent to them', () => {
    const block = groundingBlock(
      snapshotOf(
        grounding,
        readable([
          [DOC_A, { name: 'Raumliste_V3.xlsx', current: version('va1', 'Index C') }],
          [DOC_B, { name: 'Raumliste_V4.pdf', current: version('vb1', 'V3') }],
          [SHELF, { scope: 'office_shelf', projectId: null, current: version('vs1', 'V1') }],
        ]),
      ),
      { filesChosen: true },
    )
    expect(block).toContain('### GRUNDLAGE v1')
    expect(block).toContain('Nutze nur diese Dateien und Richtlinien')
    expect(block).toContain('- Raumliste_V3.xlsx (Index C, 2026-12-01)')
    expect(block).toContain('- Norm 1')
    expect(block).toContain('- Büro-Richtlinie (Büroablage, V1)')
  })

  test('guidelines without files: the agent looks for the files in the whole project, as the form promises', () => {
    const block = groundingBlock(snapshotOf({ documents: [], guidelines: grounding.guidelines }, readable([])), { filesChosen: false })
    expect(block).toContain('Suche die nötigen Dateien im ganzen Projekt')
    expect(block).not.toContain('lies keine anderen Projektdateien')
    expect(block).toContain('- Norm 1')
  })

  test('chosen files that are gone do not open the whole project', () => {
    const block = groundingBlock(snapshotOf(grounding, readable([])), { filesChosen: true })
    expect(block).toContain('lies keine anderen Projektdateien')
    expect(block).not.toContain('im ganzen Projekt')
  })

  test('a run that may read none of its chosen files says so, also without a guideline', () => {
    const files = { documents: grounding.documents, guidelines: [] }
    const block = groundingBlock(snapshotOf(files, readable([])), { filesChosen: true })
    expect(block).toContain('lies keine anderen Projektdateien')
    expect(block).toContain('keine der gewählten ist für diesen Lauf lesbar')
    expect(block).not.toContain(grounding.documents[0]!.name)
  })

  test('a run on earlier versions says so first, and keeps the older file despite a newer one', () => {
    const read = snapshotOf(grounding, readable([[DOC_A, { name: 'Raumliste_V3.xlsx', current: version('va1', 'Index C') }]]))!
    const block = groundingBlock({ ...read, pinnedFrom: { runId: 'r1', runAt: '2026-12-01T09:00:00.000Z' } }, {
      newer: [{ documentId: DOC_A, name: 'Raumliste_V3.xlsx', read: 'Index C', now: 'Index D' }],
      filesChosen: true,
    })
    expect(block).toContain('absichtlich auf den Fassungen vom 2026-12-01, nicht auf dem aktuellen Stand')
    expect(block).toContain('inzwischen gibt es Index D, lies trotzdem diese')
  })

  test('a run on earlier versions hands the agent each file with the version to read', () => {
    const read = snapshotOf(grounding, readable([[DOC_A, { name: 'Raumliste_V3.xlsx', current: version('va1', 'Index C') }]]))!
    expect(planDocumentsOf(read)?.basis[0]).toEqual({ name: 'Raumliste_V3.xlsx', shelf: 'project' })
    const pinned = { ...read, pinnedFrom: { runId: 'r1', runAt: '2026-12-01T09:00:00.000Z' } }
    expect(planDocumentsOf(pinned)?.basis[0]).toEqual({
      name: 'Raumliste_V3.xlsx',
      shelf: 'project',
      documentId: DOC_A,
      versionId: 'va1',
    })
  })

  test('a task without a basis adds nothing to the prompt', () => {
    expect(groundingBlock(null, { filesChosen: false })).toBe('')
    expect(planDocumentsOf(null)).toBeNull()
  })

  test('the run names the basis files to the agent, the office guideline on its shelf', () => {
    const snapshot = snapshotOf(
      grounding,
      readable([
        [DOC_A, { name: 'Raumliste_V3.xlsx' }],
        [DOC_B, { name: 'Raumliste_V4.pdf' }],
        [SHELF, { scope: 'office_shelf', projectId: null }],
      ]),
    )
    expect(planDocumentsOf(snapshot)).toEqual({
      basis: [
        { name: 'Raumliste_V3.xlsx', shelf: 'project' },
        { name: 'Raumliste_V4.pdf', shelf: 'project' },
        { name: 'Büro-Richtlinie', shelf: 'office_shelf' },
      ],
      excluded: [],
    })
  })
})
