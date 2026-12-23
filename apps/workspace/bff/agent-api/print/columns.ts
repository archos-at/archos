import { buildProjectBriefView } from '@/lib/project-profile/brief-view'
import type { OperationName } from '../catalog'
import { isRecord } from '../json-record'
import { cadChange, cadCheck, cadRead, cadShow } from './cad'
import { type Row, day, isEmpty, oneLine, plain, quotedWord } from './cell'
import type { Section } from './page'
import { moreFollow, sharedInLead, words } from './shape'
import { type Column, recordsIn, table } from './table'

export interface Layout {
  readonly noun: string
  readonly rows: readonly Row[]
  readonly columns: readonly Column[]
  readonly total?: number
  readonly atLeast?: boolean
  readonly more?: boolean
  readonly head?: readonly string[]
  readonly facts?: readonly string[]
  readonly before?: readonly Section[]
  readonly sections?: readonly Section[]
  readonly notes?: readonly string[]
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

const DESIGN_SAMPLE_COLUMNS = [
  column('name'),
  column('format'),
  column('stagedFileId'),
  column('link', 'url'),
  column('valid until', 'expiresAt'),
]

const namesOf = (people: unknown): string =>
  (Array.isArray(people) ? people : []).map((person) => at(person, 'name')).filter((name) => !isEmpty(name)).join(', ')

const WAITING_ON_COLUMNS = [
  column('id'),
  column('asked', ['excerpt', 'subject', 'type']),
  column('of', 'people', (row) => namesOf(row.people)),
  column('project', 'projectName'),
  dayColumn('since', 'since'),
  column('due', 'dueOn'),
  column('can remind', 'canRemind'),
]

const ARRIVING_COLUMNS = [column('id'), column('project', 'projectName'), column('expected'), column('read'), column('failed'), column('held'), column('sending')]

const INBOX_COLUMNS = [
  column('id'),
  column('what', 'type'),
  column('about', ['subject', 'excerpt']),
  column('project', 'projectName'),
  column('thing', ['resourceType', 'resourceId'], (row) => [row.resourceType, row.resourceId].filter((part) => !isEmpty(part)).join(':')),
  column('state'),
  dayColumn('when', 'updatedAt'),
]

function unconfirmedNewer(newest: unknown): string | null {
  const standing = at(newest, 'standing')
  if (standing !== 'open' && standing !== 'unclear') return null
  return [at(newest, 'id'), at(newest, 'index'), standing === 'unclear' ? 'unclear' : null].filter((part) => !isEmpty(part)).join(' ')
}

const DOCUMENT_COLUMNS = [
  column('id'),
  column('name', ['displayName', 'filename']),
  column('type', ['dossier', 'contentType'], (row) => at(row.dossier, 'documentType') ?? row.contentType),
  within('revision', 'revisionFacts', 'revision'),
  column('folderId'),
  column('read', 'status'),
  column('version', 'versionState'),
  column('replaced by', 'revision', (row) => at(at(row.revision, 'supersededBy'), 'id')),
  column('newer, unconfirmed', 'revision', (row) => unconfirmedNewer(at(row.revision, 'newest'))),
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

const TEMPLATE_COLUMNS = [
  column('id'),
  column('name'),
  column('from', 'source'),
  column('category'),
  column('skill', 'skillName'),
  column('cadence'),
  column('used by', 'usedBy'),
  column('may edit', 'canEdit'),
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

const projectIssues: Chosen = (body) =>
  Array.isArray(body.marks)
    ? {
        noun: 'issues',
        total: totalOf(body),
        rows: [...recordsIn(body.issues).map((issue) => ({ ...issue, documentName: 'none, from an answer: issue-get view project-one' })), ...recordsIn(body.marks)],
        columns: MARK_COLUMNS,
        more: moreFollow(body),
      }
    : null

const projectIssue: Chosen = (body) => {
  if (!isRecord(body.issue)) return null
  const answer = at(body.answer, 'content')
  const replies = recordsIn(body.replies).map((reply) => `${reply.byAgent === true ? 'The agent for ' : ''}${String(reply.createdByName ?? 'someone')}, ${String(reply.createdAt)}: ${String(reply.body)}`)
  const conversationId = at(body.chat, 'conversationId')
  return {
    noun: 'issue',
    rows: [body.issue],
    columns: MARK_COLUMNS,
    facts: [
      body.canChange === true ? 'The person may change it.' : 'The person may only read it.',
      typeof conversationId === 'string' ? `The answer stands in conversation ${conversationId}.` : 'The person may not open the conversation the answer stands in.',
    ],
    notes: body.answerWithheld === true ? ['The answer cites a file the person may not open, so it is withheld.'] : [],
    sections: [
      ...(typeof answer === 'string' ? [{ lead: 'The answer it came from:', blocks: [answer] }] : []),
      ...(replies.length > 0 ? [{ lead: 'Its replies, oldest first:', blocks: replies }] : []),
    ],
  }
}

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
  column('newer, unconfirmed', 'newest', (row) => (row.superseded === true ? null : unconfirmedNewer(row.newest))),
  dayColumn('added', 'uploadedAt'),
  column('matching words', ['passage', 'excerpt'], (row) => at(row.passage, 'text') ?? row.passage ?? (row.name === undefined ? null : row.excerpt)),
]

const nearestSpelling = (body: Row): string[] =>
  typeof body.suggestion === 'string' ? [`Nothing matched; „${body.suggestion}“ is the nearest spelling that does.`] : []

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
      ...(typeof body.withoutDetails === 'number' && body.withoutDetails > 0
        ? [`${body.withoutDetails} documents have no type, parties or references recorded yet: filters and counts on those leave them out.`]
        : []),
      ...(typeof body.stillReading === 'number' && body.stillReading > 0
        ? [`${body.stillReading} documents are still being read: only their names were searched.`]
        : []),
      ...nearestSpelling(body),
      ...(body.contentFailed === true
        ? ['The search inside the documents is not answering right now: only names and recorded details were searched. Say that, never that nothing is there, and ask again later.']
        : body.contentPartial === true ? ['The search inside the documents did not finish; hits may be missing.'] : []),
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

const byteSize = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`

const OVERVIEW_COLUMNS = [column('label'), column('value'), column('source')]

function overviewSource(profile: Row, key: string): string {
  const facts = isRecord(profile.facts) ? profile.facts : {}
  const raw = facts[key]
  const fact = isRecord(raw) ? raw : null
  const evidence = Array.isArray(fact?.evidence) ? fact.evidence.filter(isRecord) : []
  const document = evidence.find((entry) => entry.kind === 'document')
  if (document) {
    const fileName = typeof document.fileName === 'string' ? document.fileName : ''
    const page = typeof document.page === 'number' ? `, S. ${document.page}` : ''
    return `Dok. ${fileName}${page}`
  }
  if (evidence.some((entry) => entry.kind === 'register')) return 'Register'
  if (evidence.some((entry) => entry.kind === 'derivation')) return 'Abgeleitet'
  if (evidence.some((entry) => entry.kind === 'person')) return 'Person'
  if (fact?.source === 'onboarding') return 'Onboarding'
  if (fact?.source === 'admin_edit') return 'Admin'
  return 'Person'
}

const recentColumns = [
  column('name', 'filename'),
  dayColumn('added', 'createdAt'),
  column('status'),
  column('size', 'fileSize', (row) => (typeof row.fileSize === 'number' ? byteSize(row.fileSize) : null)),
  column('type', 'contentType'),
]

function titled(rows: readonly Row[], columns: readonly Column[], title: string): Section {
  return sharedInLead(table(rows, columns, `${title} (${rows.length}):`))
}

function unconfirmedValues(profile: Row): string[] {
  if (!isRecord(profile.assumptions)) return []
  return Object.entries(profile.assumptions).flatMap(([key, held]) =>
    isRecord(held) && !isEmpty(held.value) ? [`${words(key)} ${oneLine(plain(held.value))}`] : [],
  )
}

function courseOf(lifecycle: unknown): string[] {
  if (!isRecord(lifecycle)) return []
  const { outcome, startedOn, endedOn } = lifecycle
  return Object.entries({ outcome, started: startedOn, ended: endedOn }).flatMap(([name, value]) => (isEmpty(value) ? [] : [`${name} ${plain(value)}`]))
}

const overview: Chosen = (body) => {
  const profile = body.profile
  const display = body.profileDisplay
  if (!isRecord(profile) || !isRecord(display)) return null
  const brief = buildProjectBriefView(profile)
  const profileFacts = brief.groups.flatMap((group) => group.facts)
  const stored = Array.isArray(display.keyFacts) ? display.keyFacts.filter(isRecord) : []
  const rows: Row[] =
    profileFacts.length > 0
      ? profileFacts.map((fact) => ({
          label: fact.label,
          value: fact.value,
          source: overviewSource(profile, fact.key),
        }))
      : stored.map((fact) => ({ label: fact.label, value: fact.value, source: '–' }))
  const facts: string[] = []
  if (typeof body.status === 'string') facts.push(`Status: ${[body.status, ...courseOf(body.lifecycle)].join(', ')}.`)
  const unconfirmed = unconfirmedValues(profile)
  if (unconfirmed.length > 0) facts.push(`Waiting for confirmation: ${unconfirmed.join('; ')}.`)
  const count = typeof body.documentCount === 'number' ? body.documentCount : undefined
  if (count !== undefined) {
    const size = typeof body.totalFileSize === 'number' ? `, ${byteSize(body.totalFileSize)}` : ''
    facts.push(`Documents: ${count}${size}.`)
  }
  const summary = typeof display.summary === 'string' ? oneLine(display.summary) : ''
  if (summary) facts.push(`Summary: ${summary}`)
  const missing = Array.isArray(display.missingInfo)
    ? display.missingInfo.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
  if (missing.length > 0) facts.push(`Missing info: ${missing.map(oneLine).join('; ')}.`)
  const recent = recordsIn(body.recentDocuments)
  const sections: Section[] = recent.length > 0 ? [titled(recent, recentColumns, 'Recent documents')] : []
  return {
    noun: 'key facts',
    rows,
    columns: OVERVIEW_COLUMNS,
    head: [`Project overview ${quotedWord(String(body.name ?? body.id ?? ''))}.`],
    facts,
    sections,
  }
}

function outcomeText(label: string, value: unknown): string | null {
  if (!isRecord(value)) return null
  const missing = Array.isArray(value.missing) ? value.missing.map(String) : []
  const possible = Array.isArray(value.possible) ? value.possible.map(String) : []
  const grade = value.value === null || value.value === undefined ? 'undetermined' : `class ${String(value.value)}`
  const kind = value.highRise === true ? ' (high-rise)' : value.applicable === false ? ' (not applicable)' : ''
  return `${label}: ${grade}${kind}${missing.length > 0 ? `; missing ${missing.join(', ')}` : ''}${possible.length > 0 ? `; possible ${possible.join(', ')}` : ''}.`
}

const CONTESTED_COLUMNS = [
  column('input', 'input'),
  column('profile', 'profile'),
  column('document', 'document'),
  column('page', 'page'),
  column('document name', 'name'),
  column('document id', 'documentId'),
]

const REQUEST_COLUMNS = [
  column('missing inputs', 'missing'),
  column('document', 'document'),
  column('reason', 'reason'),
  column('sources', 'sources'),
]

const VARIANT_COLUMNS = [
  column('input', 'input'),
  column('document value', 'value', (row) => (Array.isArray(row.value) ? row.value.join(', ') : row.value)),
  column('document', 'name'),
  column('page', 'pages', (row) => (Array.isArray(row.pages) ? row.pages.join(', ') : null)),
  column('planned class', 'planned', (row) => (isRecord(row.planned) ? String(row.planned.value ?? 'undetermined') : null)),
  column('existing class', 'existing', (row) => (isRecord(row.existing) ? String(row.existing.value ?? 'undetermined') : null)),
]

const classification: Chosen = (body) => {
  if (!('planned' in body) || !('requests' in body) || !('classification' in body)) return null
  const status = String(body.status ?? 'evaluated')
  const facts: string[] = []
  if (isRecord(body.gate) && typeof body.gate.reason === 'string') facts.push(`Why: ${oneLine(body.gate.reason)}`)
  const planned = outcomeText('Planned', body.planned)
  if (planned) facts.push(planned)
  const existing = outcomeText('Existing', body.existing)
  if (existing) facts.push(existing)
  if (isRecord(body.shift)) {
    const differing = Array.isArray(body.shift.differingInputs) ? body.shift.differingInputs.map(String) : []
    const changed = body.shift.changed === null ? 'undetermined' : String(body.shift.changed)
    facts.push(`Shift: changed ${changed}${differing.length > 0 ? `; differing inputs ${differing.join(', ')}` : ''}.`)
  }
  if (isRecord(body.classification) && typeof body.classification.rule === 'string') {
    facts.push(`Rule: ${body.classification.rule}${typeof body.classification.citation === 'string' ? ` (${body.classification.citation})` : ''}.`)
  }
  const requests = recordsIn(body.requests)
  if (status === 'evaluated' && requests.length === 0) facts.push('All inputs are settled; no document is requested.')
  const contested = recordsIn(body.contested)
  const contestedRows: Row[] = contested.flatMap((entry) => {
    const sources = recordsIn(entry.sources)
    if (sources.length === 0) return [{ input: entry.input ?? entry.subject, profile: entry.profileValue, document: null, page: null, name: null, documentId: null }]
    return sources.map((source) => ({
      input: entry.input ?? entry.subject,
      profile: entry.profileValue,
      document: source.value ?? null,
      page: Array.isArray(source.pages) ? source.pages.join(', ') : null,
      name: source.name,
      documentId: source.documentId,
    }))
  })
  const variants = recordsIn(body.variants)
  const sections: Section[] = []
  if (requests.length > 0) {
    sections.push(
      titled(
        requests.map((request) => ({
          missing: Array.isArray(request.factKeys) ? request.factKeys.join(', ') : '',
          document: request.document,
          reason: request.reason,
          sources: recordsIn(request.sources)
            .map((source) => [source.title, source.reference].filter((part) => typeof part === 'string' && part).join(', '))
            .filter(Boolean)
            .join('; '),
        })),
        REQUEST_COLUMNS,
        'Requests'
      )
    )
  }
  if (contestedRows.length > 0) sections.push(titled(contestedRows, CONTESTED_COLUMNS, 'Contested inputs'))
  if (variants.length > 0) sections.push(titled(variants, VARIANT_COLUMNS, 'Document variants'))
  return {
    noun: 'classification inputs',
    rows: [],
    columns: [],
    head: [`Building classification: ${status}.`],
    facts,
    sections,
  }
}

const INVITATION_COLUMNS = [column('email'), column('role', 'roleSlug'), dayColumn('valid until', 'expiresAt')]

const QUOTE_COLUMNS = [
  column('cited as', 'numbers', (row) => (Array.isArray(row.numbers) ? row.numbers.join(', ') : undefined)),
  column('verdict'),
  column('page'),
  column('quote'),
  column('document', 'name'),
  column('documentId'),
  column('link', 'url'),
]

const checkedQuotes: Chosen = (body) => {
  const rows = recordsIn(at(body.answer, 'sources'))
  return rows && rows.length > 0 ? { noun: 'checked quotes', rows, columns: QUOTE_COLUMNS } : null
}

const modelSharing: Chosen = (body) =>
  typeof body.on === 'boolean' ? { noun: 'settings', rows: [body], columns: [column('open models share their state', 'on')] } : null

const officeWorkMode: Chosen = (body) =>
  typeof body.on === 'boolean' ? { noun: 'settings', rows: [body], columns: [column('safe changes may be done without asking', 'on')] } : null

const workMode: Chosen = (body) =>
  typeof body.mode === 'string'
    ? { noun: 'settings', rows: [body], columns: [column('mode'), column('the office allows report', 'allowed')] }
    : null

const COMPUTER_COLUMNS = [
  column('id'),
  within('person', 'person', 'name'),
  column('computer', 'model'),
  column('system', 'platform'),
  column('network name', 'name'),
  column('connected now', 'live'),
  column('last seen', 'lastSeenAt'),
  column('projects', 'projects', (row) => namesOf(row.projects)),
  column('projects you may not open', 'hiddenProjects'),
]

const MODEL_COPY_COLUMNS = [
  column('modelId', 'id'),
  column('model', 'name'),
  within('project', 'project', 'name'),
  within('projectId', 'project', 'id'),
  column('copying', 'sharing'),
  dayColumn('copied since', 'copyingSince'),
  column('newest copy', 'newest', ({ newest }) => (isRecord(newest) ? newest.at : undefined)),
  column('copies'),
  within('documentId', 'document', 'id'),
]

export const CHOSEN_COLUMNS: Partial<Record<OperationName, Chosen>> = {
  'project-overview-get': overview,
  'classification-evaluate': classification,
  'project-list': projects,
  'cad-read': cadRead,
  'cad-change-preview': cadChange,
  'cad-change-withdraw': cadChange,
  'cad-check': cadCheck,
  'cad-show': cadShow,
  'conversation-list': list('conversations', 'conversations', CONVERSATION_COLUMNS),
  'inbox-list': list('items', 'inbox items', INBOX_COLUMNS, (body) =>
    factLine('In the whole inbox', [...counted({ pending: body.pending }), ...counted(body.counts)]),
  ),
  'inbox-waiting-on-get': list('waiting', 'open requests to others', WAITING_ON_COLUMNS),
  'upload-arriving-get': list('arriving', 'uploads still being read', ARRIVING_COLUMNS),
  'document-list': list('documents', 'documents', DOCUMENT_COLUMNS, (body) => ({ facts: nearestSpelling(body) })),
  'workspace-search': search,
  'passage-check': checkedQuotes,
  'design-system-draft-preview': (body) =>
    isRecord(body.sample) ? { noun: 'sample file', rows: [body.sample], columns: DESIGN_SAMPLE_COLUMNS } : null,
  'skill-list': list('skills', 'skills', SKILL_COLUMNS, (body) => (isEmpty(body.categories) ? {} : { aside: ['categories'] })),
  'knowledge-base-get': list('files', 'files', CORPUS_COLUMNS, (body) => factLine('In the shared knowledge', counted(body.summary))),
  'norm-list': list('norms', 'norms', NORM_COLUMNS),
  'base-knowledge-work-list': list('works', 'works', WORK_COLUMNS),
  'base-knowledge-list': list('entries', 'base knowledge entries', BASE_KNOWLEDGE_COLUMNS),
  'project-task-run-list': list('runs', 'task runs', RUN_COLUMNS),
  'task-template-list': list('templates', 'task templates', TEMPLATE_COLUMNS),
  'project-annotation-list': projectIssues,
  'project-issue-get': projectIssue,
  'project-issue-chat-list': list('issues', 'issues', [column('messageId'), ...MARK_COLUMNS]),
  'project-issue-assignee-list': list('people', 'people', [column('userId'), column('name'), column('email'), column('is the person', 'you')]),
  'release-note-list': releaseNotes,
  'organization-model-sharing-get': modelSharing,
  'organization-work-mode-get': officeWorkMode,
  'work-mode-get': workMode,
  'organization-computers-get': list('computers', 'connected computers', COMPUTER_COLUMNS),
  'organization-model-copies-get': list('models', 'models', MODEL_COPY_COLUMNS, (body) => (typeof body.hidden === 'number' && body.hidden > 0 ? { facts: [`In projects you may not open: ${body.hidden} more.`] } : {})),
  'organization-invitation-list': list('invitations', 'open invitations', INVITATION_COLUMNS, (body) => (isEmpty(body.roles) ? {} : { aside: ['roles'] })),
}
