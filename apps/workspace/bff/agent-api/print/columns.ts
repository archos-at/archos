import type { OperationName } from '../catalog'
import { isRecord } from '../json-record'
import { bimElement, bimModels } from './bim-layouts'
import { callOfRoute } from './call'
import { cadChange, cadCheck, cadRead, cadReveal, cadShow } from './cad'
import { officeReports } from './cad-reports'
import { cadReleases, officeUpdates } from './cad-updates'
import { isEmpty, quotedWord, type Row } from './cell'
import { fileServers, linkedServerFolders, onOfficeServer, serverCopies, serverCopiesInProjects, serverCopy, serverCopyPlan, serverFolderChoices } from './file-servers'
import { connectedComputers, modelCopies, modelSharing } from './connected-models'
import { connector, connectorDirectory, connectors, connectorsInChat, foundTools, memberConnectors } from './connector-layouts'
import { at, byteSize, type Chosen, column, counted, dayColumn, factLine, type Layout, list, namesOf, onlyFrom, record, titled, totalOf, unconfirmedNewer, within } from './layout'
import { revisionCompare } from './revision-layouts'
import { citedSources, wikiPage } from './wiki-page-layout'
import { classification, overview, projectMembers, projectRecord, projects, recordedPeople } from './project-layouts'
import { moreFollow, words } from './shape'
import { type Column, recordsIn } from './table'
import { decision, decisions, decisionFolders, INBOX_COLUMNS, MARK_COLUMNS, projectIssue, projectIssues, RUN_COLUMNS, TEMPLATE_COLUMNS, WAITING_ON_COLUMNS } from './work-layouts'

const whyItCalls = (attention: unknown): string | null => {
  if (at(attention, 'waits') === true) return 'waits for their answer'
  const unread = at(attention, 'unread')
  return unread === 'answered' ? 'unread answer' : unread === 'failed' ? 'answer failed' : null
}

const DRAWING_COLUMNS = [
  column('id'),
  column('page'),
  column('title'),
  column('author', 'authorName'),
  column('form'),
  column('elements', 'elements', (row) => (Array.isArray(row.elements) ? row.elements.length : null)),
  dayColumn('updated', 'updatedAt'),
]
const CONVERSATION_COLUMNS = [
  column('id'),
  column('title'),
  column('projectId'),
  column('readable by', 'visibility'),
  column('calls the person', 'attention', (row) => whyItCalls(row.attention)),
  dayColumn('last changed', 'updatedAt'),
]

const DESIGN_SAMPLE_COLUMNS = [
  column('name'),
  column('format'),
  column('stagedFileId'),
  column('link', 'url'),
  column('valid until', 'expiresAt'),
]

const ARRIVING_COLUMNS = [column('id'), column('project', 'projectName'), column('expected'), column('read'), column('failed'), column('held'), column('sending')]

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

const inner = (label: string, path: string, of: (value: unknown) => unknown = (value) => value): Column => ({
  label,
  keys: [path],
  of: (row) => of(path.split('.').reduce<unknown>((value, key) => at(value, key), row)),
})

const given = (values: readonly unknown[]): unknown[] => [...new Set(values.filter((value) => !isEmpty(value)))]

const oneOrMore = (values: readonly unknown[]): unknown => (values.length > 1 ? values : values[0])

function coverageOf({ coverage, pageCount }: Row): string {
  const pages = at(coverage, 'pages')
  const counts = isRecord(coverage) ? { ...coverage, pages: pages === pageCount ? 0 : pages } : {}
  return [...counted(counts), ...counted(at(coverage, 'reasons'))].join(', ')
}

function sheetOf({ revisionFacts, dossier }: Row): unknown {
  if (!isRecord(revisionFacts)) return revisionFacts
  const { title, ...facts } = revisionFacts
  return title === at(dossier, 'title') ? facts : revisionFacts
}

const DOCUMENT_RECORD_COLUMNS = [
  column('id'),
  column('file name', 'filename', (row) => (isEmpty(row.displayName) || row.displayName === row.filename ? null : row.filename)),
  column('type', ['dossier.documentType', 'contentType'], (row) => given([at(row.dossier, 'documentType'), row.contentType])),
  inner('title', 'dossier.title'),
  column('projectId'),
  column('folderId'),
  column('came from', 'originPath'),
  column('written by', 'authoredBy'),
  column('size', 'fileSize', (row) => (typeof row.fileSize === 'number' ? byteSize(row.fileSize) : null)),
  column('pages', 'pageCount'),
  column('read', 'status'),
  column('coverage', 'coverage', coverageOf),
  column('error', 'errorMessage'),
  column('quarantine'),
  column('reading now', 'inFlight'),
  column('version', 'versionState'),
  column('versions', 'versionCount'),
  column('lifecycle'),
  inner('replaced by', 'revision.supersededBy'),
  inner('newer, unconfirmed', 'revision.newest', unconfirmedNewer),
  inner('replaces', 'revision.supersedes'),
  inner('what changed', 'revision.changeSummary'),
  column('sheet', 'revisionFacts', sheetOf),
  dayColumn('added', 'createdAt'),
  dayColumn('last changed', 'updatedAt'),
  column('tags'),
  column('topics'),
  column('about', ['summary', 'dossier.summary'], (row) => oneOrMore(given([row.summary, at(row.dossier, 'summary')]))),
  column('taken', 'capture'),
  column('marks', 'marks', (row) => counted(row.marks).join(', ')),
  column('assigned', 'assignees', (row) => namesOf(row.assignees)),
  column('base knowledge entry', 'baseKnowledgeEntryId'),
  column('mail thread', 'mailThread'),
  column('came by mail', 'mailOrigins'),
  column('source deleted', 'sourceDeletedAt'),
  inner('place', 'dossier.place'),
  inner('parties', 'dossier.parties'),
  inner('dates', 'dossier.dates'),
  inner('facts', 'dossier.facts'),
  column('refers to', 'docReferences'),
]

const documentRecord = record('Document', ({ document }) => document, DOCUMENT_RECORD_COLUMNS, ({ id }) => [
  { keys: ['collectionName', 'contentHash', 'chunkCount', 'contentTypes'], call: callOfRoute('document-status', { params: { id: String(id) } }) },
])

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

const SKILL_COLUMNS = [
  column('id'),
  column('name'),
  column('from', 'origin'),
  column('enabled'),
  column('what for', 'description'),
]

const roleOf = (role: unknown): unknown => at(role, 'key') ?? at(role, 'label')

const PARTY_COLUMNS = [
  column('id'),
  column('name'),
  column('role', 'role', (row) => roleOf(row.role)),
  column('address rules', 'addresses', (row) => recordsIn(row.addresses).length || null),
]

const PARTY_RULE_COLUMNS = [column('ruleId', 'id'), column('address or domain', 'value'), column('kind'), column('party')]

const PARTY_ROLE_COLUMNS = [column('role', ['key', 'label']), column('id')]

const partyRulesAndRoles = (body: Row): Partial<Layout> => {
  const rules = recordsIn(body.parties).flatMap((party) => recordsIn(party.addresses).map((rule) => ({ ...rule, party: party.name })))
  const roles = recordsIn(body.roles)
  return {
    facts: body.canEdit === false ? ['The person may read the parties but not change them.'] : [],
    sections: [
      ...(rules.length > 0 ? [titled(rules, PARTY_RULE_COLUMNS, 'Address rules')] : []),
      ...(roles.length > 0 ? [titled(roles, PARTY_ROLE_COLUMNS, 'Roles to pick')] : []),
    ],
  }
}

const TOPIC_COLUMNS = [
  column('id'),
  column('name'),
  column('definition'),
  column('tags', 'tags', ({ tags }) => (Array.isArray(tags) && tags.length > 0 ? tags.join(', ') : null)),
]

const TOPIC_MAIL_COLUMNS = [
  column('entryId'),
  column('threadId'),
  dayColumn('sent', 'sentAt'),
  column('from', 'sender'),
  column('party', 'party', ({ party }) => at(party, 'name')),
  column('thread', 'threadName'),
  column('heading'),
  column('there through', 'via'),
]

const topicsReadOnly = (body: Row): string[] => (body.canEdit === false ? ['The person may read the topics but not change them.'] : [])

const AGREEMENT_COLUMNS = [
  column('id'),
  column('state', 'status'),
  column('quote'),
  column('mail sent', 'mail', ({ mail }) => String(at(mail, 'sentAt') ?? '').slice(0, 10) || null),
  column('written by', 'mail', ({ mail }) => at(mail, 'sender')),
  column('entryId', 'mail', ({ mail }) => at(mail, 'entryId')),
  column('quoted by', 'marked', ({ marked }) => at(marked, 'name')),
  column('confirmed by', 'confirmed', ({ confirmed }) => at(confirmed, 'name')),
  column('revoked because', 'revoked', ({ revoked }) => at(revoked, 'reason')),
]

const agreementsOf = (body: Row): Partial<Layout> => {
  const all = recordsIn(at(body.agreements, 'all'))
  const current = at(at(body.agreements, 'current'), 'id')
  return {
    facts: [current ? `The agreed state is agreement ${String(current)}.` : 'Nothing is agreed on this topic yet.'],
    sections: all.length > 0 ? [titled(all, AGREEMENT_COLUMNS, 'Agreed states and proposals')] : [],
  }
}

const topicPage = (body: Row): Partial<Layout> => {
  const agreed = agreementsOf(body)
  return {
    facts: [
      ...(isRecord(body.topic) ? [`Topic: ${String(body.topic.name)} (id ${String(body.topic.id)}).`] : []),
      ...(isRecord(body.topic) && body.topic.definition ? [String(body.topic.definition)] : []),
      ...(body.truncated === true ? ['More mails than this page holds; the newest are shown.'] : []),
      ...(agreed.facts ?? []),
      ...topicsReadOnly(body),
    ],
    sections: agreed.sections,
  }
}

const UPLOADED_FILE_COLUMNS = [column('id'), column('name'), column('folder'), dayColumn('added', 'uploadedAt'), column('by')]

const outcomeOf = (label: string): Column => ({ label, keys: ['counts'], of: ({ counts }) => at(counts, label) || null })

const UPLOAD_COLUMNS = [
  column('id'),
  column('when', 'createdAt'),
  column('by', 'createdByName'),
  column('sent', 'expectedCount'),
  column('unchanged', 'unchangedCount', ({ unchangedCount }) => unchangedCount || null),
  column('not uploaded', 'failedCount', ({ failedCount }) => failedCount || null),
  column('left out', 'excludedCount', ({ excludedCount }) => excludedCount || null),
  ...['ready', 'reading', 'quarantined', 'failed', 'stored'].map(outcomeOf),
  column('more files, not named', 'moreFiles', ({ moreFiles }) => moreFiles || null),
]

const uploads: Chosen = (body) => {
  if (!Array.isArray(body.uploads)) return null
  const batches = recordsIn(body.uploads)
  return {
    noun: 'uploaded files',
    rows: batches.flatMap((batch) => recordsIn(batch.files).map((file) => ({ ...file, uploadedAt: batch.createdAt, by: batch.createdByName }))),
    columns: UPLOADED_FILE_COLUMNS,
    more: moreFollow(body),
    facts: onlyFrom(body, 'uploads'),
    sections: batches.length > 0 ? [titled(batches, UPLOAD_COLUMNS, 'The uploads they came in')] : [],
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
  column('documentId'),
  column('plan', ['planNumber', 'planIndex'], (row) => [row.planNumber, row.planIndex].filter((part) => !isEmpty(part)).join(' ')),
  column('replaced', 'superseded', (row) => (row.superseded === true ? 'yes' : null)),
  column('newer, unconfirmed', 'newest', (row) => (row.superseded === true ? null : unconfirmedNewer(row.newest))),
  dayColumn('added', 'uploadedAt'),
  within('page', 'passage', 'page'),
  column('matching words', ['passage', 'excerpt'], (row) => at(row.passage, 'text') ?? row.passage ?? (row.name === undefined ? null : row.excerpt)),
]

const nearestSpelling = (body: Row): string[] =>
  typeof body.suggestion === 'string' ? [`Nothing matched; „${body.suggestion}“ is the nearest spelling that does.`] : []

const daysMeant = (days: unknown): string[] =>
  isRecord(days) && !isEmpty(days)
    ? [`Days meant: ${Object.entries(days).map(([name, range]) => `${words(name)} ${['from', 'to'].flatMap((end) => (isEmpty(at(range, end)) ? [] : [`${end} ${String(at(range, end))}`])).join(' ')}`).join(', ')}.`]
    : []

const search: Chosen = (body) => {
  if (!isRecord(body.sections)) return null
  const sections = Object.entries(body.sections).filter((entry): entry is [string, Row] => isRecord(entry[1]))
  const totals = sections.map(([kind, section]) => ({ kind, total: totalOf(section) ?? recordsIn(section.hits).length, atLeast: section.totalIsLowerBound === true }))
  const next = sections.flatMap(([kind, section]) =>
    typeof section.nextCursor === 'string' && section.nextCursor !== '' ? [{ kinds: [kind], cursor: section.nextCursor }] : [],
  )
  return {
    noun: 'hits',
    kind: 'kind',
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
      ...(typeof body.projectsOnServer === 'number' && body.projectsOnServer > 0
        ? [`The office’s own server was not searched: ${body.projectsOnServer} of these projects have folders there. document-find \`mode: on-server\` finds files there by name.`]
        : []),
      ...daysMeant(body.days),
      ...nearestSpelling(body),
      ...(body.contentFailed === true
        ? ['The search inside the documents is not answering right now: only names and recorded details were searched. Say that, never that nothing is there, and ask again later.']
        : body.contentPartial === true ? ['The search inside the documents did not finish; hits may be missing.'] : []),
    ],
    next,
    ...(isEmpty(body.facets) ? {} : { aside: ['facets'] }),
  }
}

const INVITATION_COLUMNS = [column('email'), column('role', 'roleSlug'), dayColumn('valid until', 'expiresAt')]

const PROPOSAL_COLUMNS = [
  column('id'),
  column('kind'),
  column('what it would do', 'summary'),
  column('project', 'projectName'),
  column('asked for by', 'onBehalfOfName'),
  dayColumn('proposed', 'createdAt'),
  column('the person may decide', 'canDecide'),
]

const openProposals: Chosen = (body, call) => {
  const listed = recordsIn(body.proposals) ?? []
  if (listed.length === 0 || !listed.every(({ proposal }) => isRecord(proposal))) return list('proposals', 'open proposals', PROPOSAL_COLUMNS)(body, call)
  const proposals = listed.map(({ proposal, ...beside }) => ({ ...(proposal as Row), ...beside }))
  return list('proposals', 'open proposals', PROPOSAL_COLUMNS)({ ...body, proposals }, call)
}

const QUOTE_COLUMNS = [
  column('cited as', 'numbers', (row) => (Array.isArray(row.numbers) ? row.numbers.join(', ') : undefined)),
  column('verdict'),
  column('page'),
  column('quote'),
  column('document', 'name'),
  column('documentId'),
  column('link', 'url'),
]

const RECHECK_COLUMNS = ['annotationId', 'number', 'kind', 'verdict', 'reason', 'method', 'sure', 'changed', 'canCarry', 'page', 'place', 'placed', 'body'].map((key) => column(key))

/** No row is not a verdict: say that there was nothing to look for. */
function nothingRechecked(body: Row): string[] {
  if (!Array.isArray(body.marks) || body.marks.length > 0 || body.withheld === true) return []
  return [`Nothing of ${quotedWord(String(body.olderName))} was rechecked on this revision: it has no open mark, or none of its open marks got an answer.`]
}

const checkedQuotes: Chosen = (body) => {
  const rows = recordsIn(at(body.answer, 'sources'))
  return rows && rows.length > 0 ? { noun: 'checked quotes', rows, columns: QUOTE_COLUMNS } : null
}

const HELP_COLUMNS = [column('page'), column('title'), column('summary'), column('href')]

const helpAnswer: Chosen = (body) => {
  if (!Array.isArray(body.pages)) return null
  const leadsTo = { noun: 'help pages', rows: recordsIn(body.pages), columns: HELP_COLUMNS }
  if (!isRecord(body.read)) return leadsTo
  const { title, summary, href, opens, ask, when, steps } = body.read
  const lines = (lead: string, said: unknown) => (Array.isArray(said) && said.length > 0 ? [{ lead, blocks: said.map(String) }] : [])
  return {
    ...leadsTo,
    noun: 'help pages it leads to',
    head: [`Help page ${quotedWord(String(title))}: ${String(summary)}`],
    facts: [
      `The page: ${String(href)}`,
      ...(opens ? [`It opens in the app at ${String(opens)}`] : []),
      ...(ask ? [`A message that gets it done in the chat: ${quotedWord(String(ask))}`] : []),
    ],
    opening: [...lines('When it helps:', when), ...lines('How it is done, step by step:', steps)],
  }
}

export const CHOSEN_COLUMNS: Partial<Record<OperationName, Chosen>> = {
  'bim-model-list': bimModels,
  'bim-model-query': bimElement,
  'document-revision-compare': revisionCompare,
  'project-get': projectRecord,
  'project-overview-get': overview,
  'project-member-list': projectMembers,
  'project-record-get': recordedPeople,
  'classification-evaluate': classification,
  'project-list': projects,
  'cad-read': cadRead,
  'cad-change-preview': cadChange,
  'cad-change-withdraw': cadChange,
  'cad-change-reveal': cadReveal,
  'cad-check': cadCheck,
  'cad-show': cadShow,
  'conversation-list': list('conversations', 'conversations', CONVERSATION_COLUMNS),
  'inbox-list': list('items', 'inbox items', INBOX_COLUMNS, (body) => ({
    facts: [...onlyFrom(body, 'items that came or changed'), ...(factLine('In the whole inbox', [...counted({ pending: body.pending }), ...counted(body.counts)]).facts ?? [])],
    kind: 'what',
  })),
  'inbox-waiting-on-get': list('waiting', 'open requests to others', WAITING_ON_COLUMNS),
  'upload-arriving-get': list('arriving', 'uploads still being read', ARRIVING_COLUMNS),
  'document-get': documentRecord,
  'document-list': list('documents', 'documents', DOCUMENT_COLUMNS, (body) => ({ facts: [...onlyFrom(body, 'documents added'), ...nearestSpelling(body)] })),
  'workspace-search': search,
  'wiki-read': wikiPage,
  'wiki-sources-get': citedSources,
  'passage-check': checkedQuotes,
  'proposal-list': openProposals,
  'design-system-draft-preview': (body) =>
    isRecord(body.sample) ? { noun: 'sample file', rows: [body.sample], columns: DESIGN_SAMPLE_COLUMNS } : null,
  'skill-list': list('skills', 'skills', SKILL_COLUMNS, (body) => (isEmpty(body.categories) ? {} : { aside: ['categories'] })),
  'knowledge-base-get': list('files', 'files', CORPUS_COLUMNS, (body) => factLine('In the shared knowledge', counted(body.summary))),
  'norm-list': list('norms', 'norms', NORM_COLUMNS),
  'base-knowledge-work-list': list('works', 'works', WORK_COLUMNS),
  'base-knowledge-list': list('entries', 'base knowledge entries', BASE_KNOWLEDGE_COLUMNS),
  'project-task-run-list': list('runs', 'task runs', RUN_COLUMNS, (body) => ({ facts: onlyFrom(body, 'runs started') })),
  'task-template-list': list('templates', 'task templates', TEMPLATE_COLUMNS),
  'annotation-recheck': list('marks', 'rechecked marks', RECHECK_COLUMNS, (body) => ({ facts: nothingRechecked(body) })),
  'plan-drawing-list': list('drawings', 'drawings', DRAWING_COLUMNS, () => ({ aside: ['versions'] })),
  'project-annotation-list': projectIssues,
  'project-upload-list': uploads,
  'project-decision-list': decisions,
  'project-decision-get': decision,
  'project-decision-folders': decisionFolders,
  'project-issue-get': projectIssue,
  'project-issue-chat-list': list('issues', 'issues', [column('messageId'), ...MARK_COLUMNS]),
  'project-issue-assignee-list': list('people', 'people', [column('userId'), column('name'), column('email'), column('is the person', 'you')]),
  'release-note-list': releaseNotes,
  'help-get': helpAnswer,
  'organization-model-sharing-get': modelSharing,
  'organization-computers-get': connectedComputers,
  'file-servers-get': fileServers,
  'server-folders-get': linkedServerFolders,
  'server-folder-choices': serverFolderChoices,
  'server-copies-get': serverCopiesInProjects,
  'server-files-keep-run-get': serverCopy,
  'server-files-keep-runs-get': serverCopies,
  'server-files-keep-plan': serverCopyPlan,
  'server-files-search': onOfficeServer,
  'organization-cad-updates-get': officeUpdates,
  'organization-cad-reports-get': officeReports,
  'platform-cad-releases-get': cadReleases,
  'organization-model-copies-get': modelCopies,
  'project-parties-get': list('parties', 'parties', PARTY_COLUMNS, partyRulesAndRoles),
  'project-topics-get': list('topics', 'topics', TOPIC_COLUMNS, (body) => ({ facts: topicsReadOnly(body) })),
  'project-topic-get': list('mails', 'e-mails', TOPIC_MAIL_COLUMNS, topicPage),
  'connector-overview-get': connectors,
  'connector-get': connector,
  'connector-chat-get': connectorsInChat,
  'connector-tool-find': foundTools,
  'connector-directory-search': connectorDirectory,
  'organization-member-connectors-get': memberConnectors,
  'organization-invitation-list': list('invitations', 'open invitations', INVITATION_COLUMNS, (body) => (isEmpty(body.roles) ? {} : { aside: ['roles'] })),
}
