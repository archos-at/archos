// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { GroundingSnapshot, TaskGroundingView } from '@/lib/tasks/grounding'
import { groundingChange, latestVersionDate, newerSinceRun } from './grounding-diff'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'

const snap = (docs: Array<[string, string, string]>, norms: string[] = []): GroundingSnapshot => ({
  documents: docs.map(([documentId, versionId, versionAt]) => ({
    documentId,
    name: documentId.slice(-1),
    versionId,
    versionNumber: 1,
    versionLabel: versionId,
    versionAt,
  })),
  guidelines: norms.map((id) => ({ kind: 'norm' as const, id, label: id })),
})

describe('groundingChange', () => {
  it('marks the first run of a task as first', () => {
    expect(groundingChange(null, snap([[A, 'v1', '2026-12-01']])).first).toBe(true)
  })

  it('reads the same files in the same versions as unchanged', () => {
    const run = snap([[A, 'v1', '2026-12-01']], ['oib-2'])
    expect(groundingChange(run, run).same).toBe(true)
  })

  it('names a newer version, an added file, a removed file and a changed norm', () => {
    const before = snap([[A, 'v1', '2026-12-01'], [B, 'v1', '2026-12-01']], ['oib-2'])
    const after = snap([[A, 'v2', '2026-12-08'], [C, 'v1', '2026-12-08']], ['oib-2', 'oib-4'])
    const change = groundingChange(before, after)
    expect(change.newer.map((doc) => doc.documentId)).toEqual([A])
    expect(change.added.map((doc) => doc.documentId)).toEqual([C])
    expect(change.removed.map((doc) => doc.documentId)).toEqual([B])
    expect(change.guidelinesAdded.map((g) => g.id)).toEqual(['oib-4'])
    expect(change.same).toBe(false)
  })
})

describe('newerSinceRun', () => {
  it('lists only the files whose current version differs from the run', () => {
    const grounding: TaskGroundingView = {
      documents: [
        { documentId: A, name: 'A', current: { versionId: 'v2', versionNumber: 2, versionLabel: 'Index E', versionAt: null } },
        { documentId: B, name: 'B', current: { versionId: 'v1', versionNumber: 1, versionLabel: 'V1', versionAt: null } },
        { documentId: C, name: 'C', current: null },
      ],
      guidelines: [],
    }
    const run = snap([[A, 'v1', '2026-12-01'], [B, 'v1', '2026-12-01'], [C, 'v1', '2026-12-01']])
    expect(newerSinceRun(grounding, run)).toEqual([{ documentId: A, name: 'A', readLabel: 'v1', versionLabel: 'Index E' }])
  })
})

describe('latestVersionDate', () => {
  it('is the newest version date the run read', () => {
    expect(latestVersionDate(snap([[A, 'v1', '2026-11-28'], [B, 'v1', '2026-12-01']]))).toBe('2026-12-01')
  })
})
