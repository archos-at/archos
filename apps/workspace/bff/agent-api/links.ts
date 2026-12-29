import 'server-only'

import { PERSONAL_SHELF_COLLECTION_PREFIX } from '@/lib/personal-shelf/collection'
import { projectIssueHref } from '@/lib/project-issues/wire'
import { decisionHref, decisionIdHref } from '@/lib/project-decisions/href'
import { SEARCH_KINDS, type SearchKind } from '@/lib/search/search-wire'
import { describeResource } from '@/lib/sharing/registry'
import type { OperationInput } from './dispatch'
import { type AgentOperation, type LinkKind, OFFICE_SHELF, PERSONAL_SHELF } from './operation'
import { oldShelfOf } from './shelf-word'
import { isRecord } from './json-record'

type Row = Record<string, unknown>

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function callShelf(op: AgentOperation, input: OperationInput): Row {
  const shelf = op.shelfSelector && oldShelfOf(input, op.shelfSelector.in)
  return shelf === OFFICE_SHELF || shelf === PERSONAL_SHELF ? { shelf } : {}
}

function callProjectId(op: AgentOperation, input: OperationInput): string | null {
  if (op.path.startsWith('/api/projects/[id]')) return text(input.params?.id)
  const query = isRecord(input.query) ? input.query : {}
  const body = isRecord(input.body) ? input.body : {}
  const fields = isRecord(body.fields) ? body.fields : {}
  return text(query.projectId) ?? text(body.projectId) ?? text(fields.projectId)
}

function projectOf(row: Row, callProject: string | null): string | null {
  return 'projectId' in row ? text(row.projectId) : callProject
}

const enc = encodeURIComponent

const SHELF_PATHS: Readonly<Record<string, string>> = { [OFFICE_SHELF]: '/app/office-shelf', [PERSONAL_SHELF]: '/app/personal-shelf' }

function filesPath(row: Row, callProject: string | null): string | null {
  const project = projectOf(row, callProject)
  return project ? `/app/projects/${enc(project)}/files` : (SHELF_PATHS[text(row.shelf) ?? ''] ?? null)
}

const collectionOf = (row: Row): string | null =>
  text(row.collectionName) ?? (row.shelf === PERSONAL_SHELF ? PERSONAL_SHELF_COLLECTION_PREFIX : null)

const saysWhere = (row: Row, callProject: string | null): boolean =>
  callProject !== null || 'projectId' in row || text(row.shelf) !== null || collectionOf(row) !== null

function matchedPageOf(row: Row): number | null {
  const page = isRecord(row.passage) ? row.passage.page : null
  return typeof page === 'number' && Number.isSafeInteger(page) && page >= 1 ? page : null
}

type PageKind = LinkKind | SearchKind | 'issue'

interface Page {
  readonly idOf: (row: Row) => string | null
  readonly path: (id: string, row: Row, callProject: string | null) => string | null
}

const PAGES: Readonly<Record<PageKind, Page>> = {
  project: {
    idOf: (row) => text(row.id),
    path: (id) => `/app/projects/${enc(id)}/chat`,
  },
  document: {
    idOf: (row) => text(row.id) ?? text(row.documentId),
    path: (id, row, callProject) => {
      if (!saysWhere(row, callProject)) return null
      const file = describeResource('document').deepLink(id, { projectId: projectOf(row, callProject), collectionName: collectionOf(row) })
      const page = matchedPageOf(row)
      return page === null ? file : `${file}&page=${page}`
    },
  },
  annotation: {
    idOf: (row) => (text(row.documentId) ? text(row.id) : null),
    path: (id, row, callProject) =>
      filesPath(row, callProject) &&
      describeResource('document').deepLink(String(row.documentId), {
        projectId: projectOf(row, callProject),
        collectionName: collectionOf(row),
        markId: id,
      }),
  },
  decision: {
    idOf: (row) => text(row.decisionId) ?? (typeof row.number === 'number' ? text(row.id) : null),
    path: (id, row, callProject) => {
      const project = projectOf(row, callProject)
      if (!project) return null
      return typeof row.number === 'number' ? decisionHref(project, { number: row.number, folder: text(row.folder) }) : decisionIdHref(project, id)
    },
  },
  issue: {
    idOf: (row) => (text(row.projectId) ? text(row.id) : null),
    path: (id, row) => projectIssueHref(String(row.projectId), id),
  },
  folder: {
    idOf: (row) => text(row.id),
    path: (id, row, callProject) => {
      const files = filesPath(row, callProject)
      return files && `${files}?folder=${enc(id)}`
    },
  },
  'task-run': {
    idOf: (row) => text(row.runId) ?? text(row.id),
    path: (id, row, callProject) => {
      const project = projectOf(row, callProject)
      if (!project) return null
      const conversation = text(row.conversationId)
      if (conversation) return `/app/projects/${enc(project)}/chat?session=${enc(conversation)}&run=${enc(id)}`
      const task = text(row.taskId)
      return `/app/projects/${enc(project)}/automation?tab=tasks${task ? `&schedule=${enc(task)}` : ''}&task=${enc(id)}`
    },
  },
  conversation: {
    idOf: (row) => text(row.conversationId) ?? text(row.id),
    path: (id, row, callProject) => describeResource('conversation').deepLink(id, { projectId: projectOf(row, callProject) }),
  },
  'inbound-mail': {
    idOf: (row) => text(row.id),
    path: (id, row, callProject) => {
      const project = projectOf(row, callProject)
      return project ? `/app/projects/${enc(project)}/files/mail/${enc(id)}` : null
    },
  },
}

const PAGE_UNDER: Readonly<Record<string, PageKind>> = { decision: 'decision', decisions: 'decision', issue: 'issue', issues: 'issue', marks: 'annotation', annotations: 'annotation', annotation: 'annotation' }
const HITS = 'hits'
const DEEPEST_ROW = 3

const searchKindOf = (row: Row): SearchKind | undefined => SEARCH_KINDS.find((kind) => kind === row.kind)

const appPath = (value: unknown): string | null => (typeof value === 'string' && value.startsWith('/app/') ? value : null)

export function withLinks(op: AgentOperation, input: OperationInput, body: unknown, origin: string | null): unknown {
  if (!origin) return body
  const callProject = callProjectId(op, input)
  const calledShelf = callShelf(op, input)

  const linkedRow = (row: Row, key: string, depth: number): Row => {
    if ('url' in row) return row
    const kind = key === HITS ? searchKindOf(row) : (PAGE_UNDER[key] ?? (depth <= 1 ? op.links : undefined))
    const page = kind && PAGES[kind]
    const id = page?.idOf(row) ?? null
    const path = appPath(row.href) ?? (page && id ? page.path(id, { ...calledShelf, ...row }, callProject) : null)
    if (path) return { ...row, url: `${origin}${path}` }
    if (id || depth === DEEPEST_ROW) return row
    return Object.fromEntries(Object.entries(row).map(([inner, value]) => [inner, linkedIn(value, inner, depth + 1)]))
  }

  const linkedIn = (value: unknown, key: string, depth: number): unknown => {
    if (Array.isArray(value)) return value.map((each) => linkedIn(each, key, depth))
    return isRecord(value) ? linkedRow(value, key, depth) : value
  }

  return linkedIn(body, '', 0)
}
