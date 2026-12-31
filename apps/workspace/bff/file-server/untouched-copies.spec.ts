/**
 * @vitest-environment node
 */
import { is } from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import * as schema from '@/lib/db/schema'
import { documents } from '@/lib/db/schema/documents'
import { WORK_ON_A_DOCUMENT } from './untouched-copies'

/** What the workspace made of the document by itself, or what only comes with one of the others. */
const NOBODYS_WORK = [
  'agent_changes.document_id',
  'annotation_bulk_notes.document_id',
  'annotation_number_floors.document_id',
  'annotation_viewpoints.document_id',
  'bim_models.document_id',
  'document_page_map.document_id',
  'document_revision_announcements.document_id',
  'document_room_pages.document_id',
  'document_rooms.document_id',
  'document_search_facets.document_id',
  'drawing_symbol_groups.document_id',
  'drawing_symbol_kinds.document_id',
  'office_shelf_norm_keeps.document_id',
  'office_shelf_references.office_document_id',
  'page_links.source_document_id',
  'pages.document_id',
  'permit_records.document_id',
  'review_visits.document_id',
  'revision_comparisons.document_id',
  'revision_comparisons.older_document_id',
]
/** Looked at by a question of its own. */
const ASKED_APART = ['document_versions.document_id', 'file_server_kept_files.document_id']

const nameOf = (column: (typeof WORK_ON_A_DOCUMENT)[number]): string => `${getTableConfig(column.table).name}.${column.name}`

describe('what counts as work on a copy', () => {
  it('has an answer for every table that points at a document', () => {
    const pointing = Object.values(schema as Record<string, unknown>)
      .filter((table): table is PgTable => is(table, PgTable))
      .flatMap((table) =>
        getTableConfig(table).foreignKeys.flatMap((key) => {
          const { columns, foreignTable, foreignColumns } = key.reference()
          const at = foreignColumns.findIndex(({ name }) => name === 'id')
          return foreignTable === documents ? [`${getTableConfig(table).name}.${columns[at].name}`] : []
        })
      )
    const answered = [...WORK_ON_A_DOCUMENT.map(nameOf), ...NOBODYS_WORK, ...ASKED_APART]
    expect([...new Set(pointing)].filter((column) => !answered.includes(column)).toSorted()).toEqual([])
  })
})
