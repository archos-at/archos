// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { bcfExportHref, exportCounts, importBcf, importBcfDocument, importedMarksHref, importNotes, importTally } from './bcf-client'

const result = {
  importId: 'import-1',
  version: '2.1',
  otherModel: false,
  topics: [],
  counts: { created: 2, updated: 0, unchanged: 5, skipped: 1, failed: 0 },
}

describe('the BCF client', () => {
  it('asks for the version and the scope it was given', () => {
    expect(bcfExportHref('doc 1', '3.0', 'all')).toBe('/api/documents/doc%201/annotations/bcf?version=3.0&scope=all')
  })

  it('sends the file as the form’s `file` and reads what the import did', async () => {
    const run = vi.fn(async () => Response.json(result))
    const answer = await importBcf('doc-1', new File([new Uint8Array([0x50, 0x4b])], 'round.bcfzip'), run)
    const [path, init] = run.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/api/documents/doc-1/annotations/bcf')
    expect(init.method).toBe('POST')
    expect((init.body as FormData).get('file')).toBeInstanceOf(File)
    expect(answer.counts.created).toBe(2)
  })

  it('names a BCF document of the project to the same route, as `sourceDocumentId` and no file', async () => {
    const run = vi.fn(async () => Response.json(result))
    await importBcfDocument('model-doc', 'bcf-doc', run)
    const [path, init] = run.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/api/documents/model-doc/annotations/bcf')
    const form = init.body as FormData
    expect([form.get('sourceDocumentId'), form.get('file')]).toEqual(['bcf-doc', null])
  })

  it('links to the model at the first annotation the import made or added to, or to the model alone', () => {
    const topics = [
      { guid: 'a', outcome: 'unchanged' as const, annotationId: 'old', notes: [] },
      { guid: 'b', outcome: 'updated' as const, annotationId: 'added', notes: [] },
    ]
    expect(importedMarksHref('p 1', 'model', { ...result, topics })).toBe('/app/projects/p%201/files?doc=model&mark=added')
    expect(importedMarksHref('p1', 'model', { ...result, topics: topics.slice(0, 1) })).toBe('/app/projects/p1/files?doc=model&mark=old')
    expect(importedMarksHref('p1', 'model', result)).toBe('/app/projects/p1/files?doc=model')
  })

  it('tallies only what happened, in the order a person reads it', () => {
    expect(importTally(result)).toEqual([
      { kind: 'created', count: 2 },
      { kind: 'unchanged', count: 5 },
      { kind: 'skipped', count: 1 },
    ])
  })

  it('names the annotations to look at, by what the import could not take as the file had it', () => {
    const topic = (number: number | undefined, notes: { key: string; count?: number; value?: string }[]) => ({ guid: `t${number}`, outcome: 'created', number, notes })
    const notes = importNotes({
      ...result,
      topics: [
        topic(7, [{ key: 'viewsCut', count: 2 }, { key: 'statusKept', value: 'Open' }]),
        topic(3, [{ key: 'repliesCut', count: 1 }, { key: 'type', value: 'Clash' }]),
        topic(undefined, [{ key: 'missing', count: 1 }]),
        topic(4, [{ key: 'snapshot', value: 'not_an_image' }]),
      ],
    } as Parameters<typeof importNotes>[0])
    expect(notes).toEqual([
      { line: 'statusKept', numbers: [7] },
      { line: 'shortened', numbers: [3, 7] },
      { line: 'snapshot', numbers: [4] },
    ])
  })

  it('counts what each scope writes, leaving out what the agent only proposed', () => {
    expect(exportCounts([{ status: 'open' }, { status: 'proposed' }, { status: 'resolved' }, { status: 'dismissed' }])).toEqual({ open: 1, all: 3 })
    expect(exportCounts([{ status: 'resolved' }])).toEqual({ open: 0, all: 1 })
  })
})
