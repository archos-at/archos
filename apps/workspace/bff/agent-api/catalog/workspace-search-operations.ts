import {
  searchBodyInputSchema,
  searchBodySchema,
  searchExportQuerySchema,
  searchScopeQuerySchema,
  suggestBodySchema,
} from '@/lib/search/search-wire'
import type { AgentOperation } from '../operation'

export const workspaceSearchOperations = [
  {
    name: 'workspace-search',
    domain: 'documents',
    summary: 'Search everything the person may read, with filters',
    description:
      'Searches every shared shelf, or one `shelf` (a project id, `office_shelf` or `personal`), a project’s folder ' +
      '(`folderId`): documents by name, by what ingestion read (type, parties, facts, ' +
      'references, drawing number, revision, scale) and by content with passage and page; also annotations, ' +
      'folders, projects and conversations (`kinds`). `filters.uploaded` `{ from: "-7d" }` is what came lately, `uploadedBy: ["me"]` the person’s own; ' +
      '`days` answers the day it began. `sort` orders like a drawing register, `facets` counts per ' +
      'value, `cursor` pages one kind. Read the document before quoting a passage. It does not search the office’s own file server: files-browse `grep` under `/server/` does.',
    method: 'POST',
    path: '/api/search',
    query: searchScopeQuerySchema,
    body: searchBodySchema,
    readOnly: true,
    spansProjects: 'unlessScoped',
    shelfSelector: { in: 'query', required: false },
    flatNames: { 'body.text': 'query' },
    load: () => import('@/app/api/search/route'),
  },
  {
    name: 'workspace-search-suggest',
    domain: 'documents',
    summary: 'Complete a search filter from document values',
    description:
      'Values documents in reach hold for one workspace-search filter, starting as `prefix`, with document ' +
      'counts, under the same scope and `filters`. `cites` values are tokens.',
    method: 'POST',
    path: '/api/search/suggest',
    query: searchScopeQuerySchema,
    body: suggestBodySchema,
    readOnly: true,
    spansProjects: 'unlessScoped',
    shelfSelector: { in: 'query', required: false },
    load: () => import('@/app/api/search/suggest/route'),
  },
  {
    name: 'workspace-search-export',
    domain: 'documents',
    summary: 'Export the documents a search finds as a drawing register file',
    description:
      'The documents of a search (same scope and body as workspace-search) as a drawing register, csv (semicolon) or xlsx, ' +
      'one row per document in the search order. Refused above 5000 documents: narrow the filters.',
    method: 'POST',
    path: '/api/search/export',
    query: searchExportQuerySchema,
    body: searchBodyInputSchema,
    readOnly: true,
    spansProjects: 'unlessScoped',
    binaryResponse: ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    shelfSelector: { in: 'query', required: false },
    load: () => import('@/app/api/search/export/route'),
  },
] as const satisfies readonly AgentOperation[]
