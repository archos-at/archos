import { describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getDb: () => { throw new Error('no database in this spec') } }))

const {
  BasisMovedError,
  groundingBlock,
  groundingViewOf,
  planDocumentsOf,
  requireGroundingReadable,
  requireSameVersions,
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
      { documentId: id, name: `file-${id.slice(-1)}`, scope: 'project', projectId: 'p1', current: null, ...doc },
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

  test('the task view shows each file with the version current now', () => {
    const view = groundingViewOf(grounding, docs)
    expect(view?.documents[0].current?.versionLabel).toBe('Index C')
  })

  test('repeating a run exactly is refused once a file it read has a newer version', () => {
    const snapshot = snapshotOf(grounding, docs)!
    const moved = readable([
      [DOC_A, { name: 'Raumliste_V3.xlsx', current: version('va2', 'Index D') }],
      [DOC_B, { name: 'Raumliste_V4.pdf', current: version('vb1', 'V3') }],
    ])
    let caught: unknown
    try {
      requireSameVersions(snapshot, moved)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(BasisMovedError)
    expect((caught as InstanceType<typeof BasisMovedError>).status).toBe(409)
    expect((caught as InstanceType<typeof BasisMovedError>).code).toBe('BASIS_MOVED')
    expect((caught as InstanceType<typeof BasisMovedError>).details).toEqual([
      { name: 'Raumliste_V3.xlsx', read: 'Index C', now: 'Index D' },
    ])
  })

  test('the same versions repeat without a word', () => {
    const snapshot = snapshotOf(grounding, docs)!
    expect(() => requireSameVersions(snapshot, docs)).not.toThrow()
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
    )
    expect(block).toContain('### GRUNDLAGE v1')
    expect(block).toContain('Nutze nur diese Dateien und Richtlinien')
    expect(block).toContain('- Raumliste_V3.xlsx (Index C, 2026-12-01)')
    expect(block).toContain('- Norm 1')
    expect(block).toContain('- Büro-Richtlinie (Büroablage, V1)')
  })

  test('a task without a basis adds nothing to the prompt', () => {
    expect(groundingBlock(null)).toBe('')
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
