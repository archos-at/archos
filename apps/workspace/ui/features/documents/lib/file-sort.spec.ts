/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { DEFAULT_FILE_SORT, sortFiles, sortFolders } from './file-sort'
import type { FileItem } from '../components/project-file-workspace'

const doc = (overrides: Partial<FileItem> = {}): FileItem => ({
  id: overrides.filename ?? 'id',
  filename: 'Plan.pdf',
  displayName: null,
  fileSize: 1_000,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-06-01T09:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
  ...overrides,
})

const names = (files: FileItem[]): string[] => files.map((f) => f.filename)

describe('sortFiles', () => {
  test('orders drawings the way they are numbered, not lexicographically', () => {
    const files = [doc({ filename: 'Plan_10.pdf' }), doc({ filename: 'Plan_2.pdf' }), doc({ filename: 'Plan_1.pdf' })]

    expect(names(sortFiles(files, { key: 'name', direction: 'asc' }, 'de'))).toEqual([
      'Plan_1.pdf',
      'Plan_2.pdf',
      'Plan_10.pdf',
    ])
  })

  test('puts what was worked on last on top, and takes the day it was added where nobody has worked on it since', () => {
    const files = [
      doc({ filename: 'Protokoll.pdf', createdAt: '2026-06-02T09:00:00Z' }),
      doc({ filename: 'Bemusterung.md', createdAt: '2026-01-01T09:00:00Z', editedAt: '2026-06-03T09:00:00Z' }),
      doc({ filename: 'Grundriss.pdf', createdAt: '2026-02-01T09:00:00Z', editedAt: '2026-06-01T09:00:00Z' }),
    ]

    expect(names(sortFiles(files, DEFAULT_FILE_SORT, 'de'))).toEqual(['Bemusterung.md', 'Protokoll.pdf', 'Grundriss.pdf'])
  })

  test('puts what needs acting on first when sorting by status', () => {
    const files = [
      doc({ filename: 'ready.pdf', status: 'completed' }),
      doc({ filename: 'processing.pdf', status: 'processing' }),
      doc({ filename: 'failed.pdf', status: 'failed' }),
    ]

    expect(names(sortFiles(files, { key: 'status', direction: 'asc' }, 'en'))).toEqual([
      'failed.pdf',
      'processing.pdf',
      'ready.pdf',
    ])
  })

  test('ranks a file in no status group after every group, held and unindexed alike', () => {
    const files = [
      doc({ filename: 'stored.pdf', status: 'stored' }),
      doc({ filename: 'quarantined.pdf', status: 'quarantined' }),
      doc({ filename: 'ready.pdf', status: 'completed' }),
      doc({ filename: 'failed.pdf', status: 'failed' }),
      doc({ filename: 'processing.pdf', status: 'ingesting' }),
    ]

    expect(names(sortFiles(files, { key: 'status', direction: 'asc' }, 'en'))).toEqual([
      'failed.pdf',
      'processing.pdf',
      'ready.pdf',
      'quarantined.pdf',
      'stored.pdf',
    ])
  })

  test('counts a model that is copied by itself as old as its last copy', () => {
    const copied = doc({ filename: 'haus.ifc', createdAt: '2026-01-01T00:00:00Z', modelCopy: {
        name: 'haus',
        standing: { newest: { at: '2026-03-01T00:00:00Z', by: null }, copying: { kind: 'on', since: '2026-01-01T00:00:00Z' }, answers: { kind: 'newest' } },
      },
    })
    const files = [doc({ filename: 'plan.pdf', createdAt: '2026-02-01T00:00:00Z' }), copied]
    expect(names(sortFiles(files, { key: 'added', direction: 'desc' }, 'en'))).toEqual(['haus.ifc', 'plan.pdf'])
  })

  test('sorts by size and by date, descending being the useful default', () => {
    const files = [
      doc({ filename: 'small.pdf', fileSize: 10, createdAt: '2026-01-01T00:00:00Z' }),
      doc({ filename: 'huge.ifc', fileSize: 150_000_000, createdAt: '2026-05-01T00:00:00Z' }),
    ]

    expect(names(sortFiles(files, { key: 'size', direction: 'desc' }, 'en'))).toEqual(['huge.ifc', 'small.pdf'])
    expect(names(sortFiles(files, { key: 'added', direction: 'desc' }, 'en'))).toEqual(['huge.ifc', 'small.pdf'])
  })

  test('does not mutate the input', () => {
    const files = [doc({ filename: 'b.pdf' }), doc({ filename: 'a.pdf' })]
    sortFiles(files, { key: 'name', direction: 'asc' }, 'en')
    expect(names(files)).toEqual(['b.pdf', 'a.pdf'])
  })
})

describe('sortFolders', () => {
  const folder = (name: string) => ({ id: name, parentId: null, name, path: `/${name}` })
  const folders = [folder('Plan 10'), folder('Plan 2'), folder('Abgabe')]
  const order = (list: { name: string }[]) => list.map((f) => f.name)

  test('orders names naturally, so „Plan 2“ comes before „Plan 10“, and follows the name direction', () => {
    expect(order(sortFolders(folders, { key: 'name', direction: 'asc' }, 'de'))).toEqual(['Abgabe', 'Plan 2', 'Plan 10'])
    expect(order(sortFolders(folders, { key: 'name', direction: 'desc' }, 'de'))).toEqual(['Plan 10', 'Plan 2', 'Abgabe'])
  })

  test('keeps folders in name order while the files are sorted by anything else', () => {
    const dated = folders.map((item, index) => ({ ...item, createdAt: `2026-0${index + 1}-01T00:00:00Z` }))
    for (const key of ['added', 'size', 'status', 'type'] as const) {
      expect(order(sortFolders(dated, { key, direction: 'desc' }, 'de'))).toEqual(['Abgabe', 'Plan 2', 'Plan 10'])
    }
  })
})
