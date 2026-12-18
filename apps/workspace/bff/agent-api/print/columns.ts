import type { OperationName } from '../catalog'
import { isRecord } from '../json-record'
import { type Row, day, isEmpty } from './cell'
import { moreFollow, words } from './shape'
import { type Column, recordsIn } from './table'

export interface Layout {
  readonly noun: string
  readonly rows: readonly Row[]
  readonly columns: readonly Column[]
  readonly total?: number
  readonly atLeast?: boolean
  readonly more?: boolean
  readonly facts?: readonly string[]
  readonly aside?: readonly string[]
  readonly next?: readonly Readonly<Record<string, unknown>>[]
}

type Chosen = (body: Row) => Layout | null

function column(label: string, keys: string | readonly string[] = label, of?: (row: Row) => unknown): Column {
  const list = typeof keys === 'string' ? [keys] : keys
  return { label, keys: list, of: of ?? ((row) => list.map((key) => row[key]).find((value) => !isEmpty(value))) }
}

const dayColumn = (label: string, key: string): Column => column(label, key, (row) => day(row[key]))

const at = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined)

const within = (label: string, key: string, inner: string): Column => column(label, key, (row) => at(row[key], inner))

function totalOf(body: Row): number | undefined {
  return typeof body.total === 'number' ? body.total : undefined
}

const list =
  (key: string, noun: string, columns: readonly Column[], beside: (body: Row) => Partial<Layout> = () => ({})): Chosen =>
  (body) => (Array.isArray(body[key]) ? { noun, rows: recordsIn(body[key]), columns, total: totalOf(body), more: moreFollow(body), ...beside(body) } : null)

const counted = (value: unknown): string[] =>
  isRecord(value) ? Object.entries(value).flatMap(([key, count]) => (typeof count === 'number' && count > 0 ? [`${count} ${words(key)}`] : [])) : []

const PROJECT_COLUMNS = [
  column('id'),
  column('name'),
  column('address', 'siteAddress'),
  column('status'),
  dayColumn('created', 'createdAt'),
]

const CONVERSATION_COLUMNS = [
  column('id'),
  column('title'),
  column('projectId'),
  column('readable by', 'visibility'),
  dayColumn('last changed', 'updatedAt'),
]

const INBOX_COLUMNS = [
  column('id'),
  column('what', 'type'),
  column('about', ['subject', 'excerpt']),
  column('project', 'projectName'),
  column('thing', ['resourceType', 'resourceId'], (row) => [row.resourceType, row.resourceId].filter((part) => !isEmpty(part)).join(':')),
  column('state'),
  dayColumn('when', 'updatedAt'),
]

const DOCUMENT_COLUMNS = [
  column('id'),
  column('name', ['displayName', 'filename']),
  column('type', ['dossier', 'contentType'], (row) => at(row.dossier, 'documentType') ?? row.contentType),
  within('revision', 'revisionFacts', 'revision'),
  column('folderId'),
  column('read', 'status'),
  column('version', 'versionState'),
  column('replaced by', 'revision', (row) => at(at(row.revision, 'supersededBy'), 'id')),
  dayColumn('added', 'createdAt'),
  column('about', 'summary'),
]

const CORPUS_COLUMNS = [
  column('file', 'fileName'),
  column('title', 'displayTitle'),
  column('kind', 'docClass'),
  column('country', 'countryId'),
  column('state'),
]

const WORK_COLUMNS = [
  column('id'),
  column('designation'),
  column('title'),
  column('kind'),
  column('territories', 'territoryIds', (row) => (Array.isArray(row.territoryIds) ? row.territoryIds.join(', ') : undefined)),
]

const NORM_COLUMNS = [
  column('id'),
  column('short'),
  column('title'),
  column('rank'),
  column('land', 'federalState'),
  column('binding', 'bindingNote'),
]

const BASE_KNOWLEDGE_COLUMNS = [
  column('id'),
  within('title', 'values', 'title'),
  within('designation', 'values', 'designation'),
  within('edition', 'values', 'editionLabel'),
  within('licence', 'values', 'licenceClass'),
  column('status'),
  column('folderId'),
  column('documentId'),
]

const RUN_COLUMNS = [
  column('id'),
  column('title'),
  column('status'),
  column('review'),
  column('because', 'reviewReason'),
  column('asked by', 'requesterName'),
  dayColumn('started', 'createdAt'),
  column('filed document', 'filedDocumentId'),
  column('taskId'),
  column('conversationId'),
]

const SKILL_COLUMNS = [
  column('id'),
  column('name'),
  column('from', 'origin'),
  column('enabled'),
  column('what for', 'description'),
]

const MARK_COLUMNS = [
  column('id'),
  column('words', 'body'),
  column('kind'),
  column('document', 'documentName'),
  column('documentId'),
  column('page'),
  column('assigned', 'assigneeName'),
  column('due', 'dueOn'),
  column('by', 'createdByName'),
  column('status'),
  column('replies', 'replies', (row) => recordsIn(row.replies).length || null),
]

const RELEASE_COLUMNS = [column('week'), column('area'), column('kind', 'section'), column('text')]

const ENGLISH = 'en'

function releaseRows(body: Row): Row[] {
  return recordsIn(body.weeks).flatMap((week) =>
    recordsIn(week.notes).map((note) => ({ week: week.version ?? week.id, area: note.area, section: note.section, text: at(note.text, ENGLISH) ?? note.text })),
  )
}

const releaseNotes: Chosen = (body) =>
  Array.isArray(body.weeks)
    ? { noun: 'release notes', rows: releaseRows(body), columns: RELEASE_COLUMNS, more: moreFollow(body), facts: areaFacts(body) }
    : null

const areaFacts = (body: Row): string[] => (isEmpty(body.areas) ? [] : [`By area in all: ${recordsIn(body.areas).map((area) => `${String(area.id)} ${String(area.count)}`).join(', ')}.`])

const SEARCH_COLUMNS = [
  column('id'),
  column('kind'),
  column('name', ['name', 'title', 'excerpt']),
  column('type', ['documentType', 'annotationKind']),
  column('project', 'projectName'),
  column('projectId'),
  column('plan', ['planNumber', 'planIndex'], (row) => [row.planNumber, row.planIndex].filter((part) => !isEmpty(part)).join(' ')),
  column('replaced', 'superseded', (row) => (row.superseded === true ? 'yes' : null)),
  dayColumn('added', 'uploadedAt'),
  column('matching words', ['passage', 'excerpt'], (row) => at(row.passage, 'text') ?? row.passage ?? (row.name === undefined ? null : row.excerpt)),
]

const search: Chosen = (body) => {
  if (!isRecord(body.sections)) return null
  const sections = Object.entries(body.sections).filter((entry): entry is [string, Row] => isRecord(entry[1]))
  const totals = sections.map(([kind, section]) => ({ kind, total: totalOf(section) ?? recordsIn(section.hits).length, atLeast: section.totalIsLowerBound === true }))
  const next = sections.flatMap(([kind, section]) =>
    typeof section.nextCursor === 'string' && section.nextCursor !== '' ? [{ kinds: [kind], cursor: section.nextCursor }] : [],
  )
  return {
    noun: 'hits',
    rows: sections.flatMap(([, section]) => recordsIn(section.hits)),
    columns: SEARCH_COLUMNS,
    total: totals.reduce((sum, { total }) => sum + total, 0),
    atLeast: totals.some(({ atLeast }) => atLeast),
    more: next.length > 0,
    facts: [
      ...(totals.length > 1 ? [`By kind: ${totals.map(({ kind, total }) => `${kind} ${total}`).join(', ')}.`] : []),
      ...(typeof body.unread === 'number' && body.unread > 0 ? [`${body.unread} documents were not read, so their text was not searched.`] : []),
      ...(body.contentPartial === true ? ['The search inside the documents did not finish; hits may be missing.'] : []),
    ],
    next,
    ...(isEmpty(body.facets) ? {} : { aside: ['facets'] }),
  }
}

const projects: Chosen = (body) => {
  if (!Array.isArray(body.result)) return null
  const rows = recordsIn(body.result)
  return rows.some((row) => 'profile' in row) ? null : { noun: 'projects', rows, columns: PROJECT_COLUMNS }
}

const factLine = (where: string, counts: readonly string[]): Partial<Layout> => (counts.length > 0 ? { facts: [`${where}: ${counts.join(', ')}.`] } : {})

export const CHOSEN_COLUMNS: Partial<Record<OperationName, Chosen>> = {
  'project-list': projects,
  'conversation-list': list('conversations', 'conversations', CONVERSATION_COLUMNS),
  'inbox-list': list('items', 'inbox items', INBOX_COLUMNS, (body) =>
    factLine('In the whole inbox', [...counted({ pending: body.pending }), ...counted(body.counts)]),
  ),
  'document-list': list('documents', 'documents', DOCUMENT_COLUMNS),
  'workspace-search': search,
  'skill-list': list('skills', 'skills', SKILL_COLUMNS, (body) => (isEmpty(body.categories) ? {} : { aside: ['categories'] })),
  'knowledge-base-get': list('files', 'files', CORPUS_COLUMNS, (body) => factLine('In the shared knowledge', counted(body.summary))),
  'norm-list': list('norms', 'norms', NORM_COLUMNS),
  'base-knowledge-work-list': list('works', 'works', WORK_COLUMNS),
  'base-knowledge-list': list('entries', 'base knowledge entries', BASE_KNOWLEDGE_COLUMNS),
  'project-task-run-list': list('runs', 'task runs', RUN_COLUMNS),
  'project-annotation-list': list('marks', 'issues', MARK_COLUMNS),
  'release-note-list': releaseNotes,
}
