// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { FileItem } from '../components/project-file-workspace'
import type { DocumentKind } from '../document-kind'
import {
  NO_FILE_FILTERS,
  applyFileFilters,
  statusGroupOf,
  tagOptions,
  FILE_KIND_FILTERS,
} from './file-filters'

const file = (overrides: Partial<FileItem> & { id: string }): FileItem =>
  ({
    filename: 'doc.pdf',
    displayName: null,
    fileSize: 1,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    ...overrides,
  }) as FileItem

describe('statusGroupOf', () => {
  test('collapses the pipeline vocabulary onto the three questions people ask', () => {
    expect(statusGroupOf('ingesting')).toBe('processing')
    expect(statusGroupOf('processing')).toBe('processing')
    expect(statusGroupOf('pending')).toBe('processing')
    expect(statusGroupOf('completed')).toBe('ready')
    expect(statusGroupOf('failed')).toBe('failed')
  })

  test('puts a stored, quarantined or uploaded row in no group', () => {
    expect(statusGroupOf('stored')).toBeNull()
    expect(statusGroupOf('quarantined')).toBeNull()
    expect(statusGroupOf('uploaded')).toBeNull()
  })

  test('treats an unmapped status as in progress, never as citable', () => {
    expect(statusGroupOf('some-new-state')).toBe('processing')
    expect(statusGroupOf(null)).toBe('processing')
    expect(statusGroupOf(undefined)).toBe('processing')
  })
})

describe('FILE_KIND_FILTERS', () => {
  test('offers every kind inferDocumentKind can return', () => {
    const everyKind: Record<DocumentKind, true> = {
      page: true,
      floorplan: true,
      section: true,
      siteplan: true,
      notice: true,
      photo: true,
      model: true,
      sheet: true,
      text: true,
      document: true,
    }
    expect([...FILE_KIND_FILTERS].sort()).toEqual(Object.keys(everyKind).sort())
  })
})

describe('applyFileFilters', () => {
  const files = [
    file({ id: 'a', filename: 'Grundriss EG.pdf', status: 'completed' }),
    file({ id: 'b', filename: 'Bericht.pdf', status: 'failed' }),
    file({ id: 'c', filename: 'Modell.ifc', status: 'ingesting' }),
  ]

  test('narrows by status group, not by the raw status string', () => {
    const result = applyFileFilters(files, { ...NO_FILE_FILTERS, statuses: ['processing'] }, {
      canCollaborate: true,
    })
    expect(result.map((f) => f.id)).toEqual(['c'])
  })

  test('narrows by inferred kind, so an .ifc is a model whatever it is named', () => {
    const result = applyFileFilters(files, { ...NO_FILE_FILTERS, kinds: ['model'] }, {
      canCollaborate: true,
    })
    expect(result.map((f) => f.id)).toEqual(['c'])
  })

  test('a file in no status group matches no status filter, and is shown with none on', () => {
    const held = [
      file({ id: 'ready', status: 'completed' }),
      file({ id: 'stored', status: 'stored' }),
      file({ id: 'quarantined', status: 'quarantined' }),
    ]
    const ctx = { canCollaborate: true }

    expect(applyFileFilters(held, { ...NO_FILE_FILTERS, statuses: ['processing'] }, ctx)).toEqual([])
    expect(
      applyFileFilters(held, { ...NO_FILE_FILTERS, statuses: ['ready'] }, ctx).map((f) => f.id)
    ).toEqual(['ready'])
    expect(
      applyFileFilters(held, { ...NO_FILE_FILTERS, statuses: ['failed', 'processing', 'ready'] }, ctx)
        .map((f) => f.id)
    ).toEqual(['ready'])
    expect(applyFileFilters(held, NO_FILE_FILTERS, ctx)).toBe(held)
  })

  test('a .csv is a sheet and a .md is a text note, so both are reachable from the kind menu', () => {
    const notes = [
      file({ id: 'table', filename: 'Zeitplan.csv', contentType: 'text/csv' }),
      file({ id: 'note', filename: 'Projektnotiz.md', contentType: 'text/markdown' }),
      file({ id: 'letter', filename: 'Brief.pdf', contentType: 'application/pdf' }),
    ]
    const ctx = { canCollaborate: true }

    expect(
      applyFileFilters(notes, { ...NO_FILE_FILTERS, kinds: ['sheet'] }, ctx).map((f) => f.id)
    ).toEqual(['table'])
    expect(
      applyFileFilters(notes, { ...NO_FILE_FILTERS, kinds: ['text'] }, ctx).map((f) => f.id)
    ).toEqual(['note'])
  })

  test('a page the office wrote is found as a page, a Markdown file of the agent as a text', () => {
    const written = [
      file({ id: 'page', filename: 'Protokoll.md', contentType: 'text/markdown', authoredBy: 'user' }),
      file({ id: 'made', filename: 'Auszug.md', contentType: 'text/markdown', authoredBy: 'agent' }),
    ]
    const ctx = { canCollaborate: true }

    expect(applyFileFilters(written, { ...NO_FILE_FILTERS, kinds: ['page'] }, ctx).map((f) => f.id)).toEqual(['page'])
    expect(applyFileFilters(written, { ...NO_FILE_FILTERS, kinds: ['text'] }, ctx).map((f) => f.id)).toEqual(['made'])
  })

  test('ANDs the dimensions', () => {
    const result = applyFileFilters(
      files,
      { ...NO_FILE_FILTERS, kinds: ['model'], statuses: ['ready'] },
      { canCollaborate: true }
    )
    expect(result).toHaveLength(0)
  })

  test('ignores assignment entirely when collaboration is off', () => {
    const withAssignees = [file({ id: 'a', assignees: [{ userId: 'u1' } as never] })]
    expect(
      applyFileFilters(withAssignees, { ...NO_FILE_FILTERS, assignment: 'unassigned' }, {
        canCollaborate: false,
      })
    ).toHaveLength(1)
  })

  test('does NOT apply the authorship filter, which the listing endpoint answers', () => {
    expect(
      applyFileFilters(files, { ...NO_FILE_FILTERS, agentAuthoredOnly: true }, { canCollaborate: true })
    ).toBe(files)
  })
})

describe('Freigabe ausstehend', () => {
  test('keeps only the documents whose newest version is waiting for a decision', () => {
    const files = [
      file({ id: 'a', versionState: 'in_review' }),
      file({ id: 'b', versionState: 'published' }),
      file({ id: 'c', versionState: 'draft' }),
    ]
    expect(
      applyFileFilters(files, { ...NO_FILE_FILTERS, reviewPendingOnly: true }, {
        canCollaborate: true,
      }).map((row) => row.id),
    ).toEqual(['a'])
  })

  test('does not claim a row whose version state the listing never read', () => {
    const files = [file({ id: 'a', versionState: null }), file({ id: 'b' })]
    expect(
      applyFileFilters(files, { ...NO_FILE_FILTERS, reviewPendingOnly: true }, {
        canCollaborate: true,
      }),
    ).toEqual([])
  })
})

describe('tag filter', () => {
  const files = [
    file({ id: 'a', tags: ['Brandschutz', 'Gutachten'] }),
    file({ id: 'b', tags: ['brandschutz'] }),
    file({ id: 'c', tags: ['Detail'] }),
    file({ id: 'd', tags: null }),
  ]
  const ctx = { canCollaborate: false }

  test('matches a document carrying ANY chosen tag, whatever the case', () => {
    const narrowed = applyFileFilters(files, { ...NO_FILE_FILTERS, tags: ['brandschutz', 'detail'] }, ctx)
    expect(narrowed.map((row) => row.id)).toEqual(['a', 'b', 'c'])
  })

  test('offers only the tags that exist, most frequent first, spelled as first seen', () => {
    expect(tagOptions(files, 'de')).toEqual([
      { key: 'brandschutz', label: 'Brandschutz', count: 2 },
      { key: 'detail', label: 'Detail', count: 1 },
      { key: 'gutachten', label: 'Gutachten', count: 1 },
    ])
    expect(tagOptions([file({ id: 'x' })], 'de')).toEqual([])
  })

  test('offers a token by its label and filters by the token', () => {
    const mail = [file({ id: 'm', tags: ['correspondence'] }), file({ id: 'n', tags: ['Detail'] })]
    const labelOf = (tag: string) => (tag === 'correspondence' ? 'Korrespondenz' : tag)
    expect(tagOptions(mail, 'de', labelOf)).toEqual([
      { key: 'detail', label: 'Detail', count: 1 },
      { key: 'correspondence', label: 'Korrespondenz', count: 1 },
    ])
    const narrowed = applyFileFilters(mail, { ...NO_FILE_FILTERS, tags: ['correspondence'] }, ctx)
    expect(narrowed.map((row) => row.id)).toEqual(['m'])
  })
})
