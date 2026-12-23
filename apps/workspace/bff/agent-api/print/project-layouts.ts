import { buildProjectBriefView } from '@/lib/project-profile/brief-view'
import { isRecord } from '../json-record'
import { callOfRoute, callText, type DoorCall } from './call'
import { isEmpty, oneLine, plain, quotedWord, type Row } from './cell'
import { at, byteSize, type Chosen, column, dayColumn, type Layout, list, record, titled, totalOf } from './layout'
import type { Elsewhere } from './left-out'
import type { Section } from './page'
import { nounOfRoute, shapeOf, sharedInLead, words } from './shape'
import { type Column, recordsIn, table } from './table'

const PROJECT_COLUMNS = [
  column('id'),
  column('name'),
  column('address', 'siteAddress'),
  column('status'),
  dayColumn('created', 'createdAt'),
]

const profileFact = (label: string, key: string): Column => ({
  label,
  keys: [],
  of: ({ profile, name }) => {
    const value = at(at(at(profile, 'facts'), key), 'value')
    return value === name ? null : value
  },
})

const PROJECT_RECORD_COLUMNS = [
  column('id'),
  profileFact('known as', 'project_name'),
  profileFact('address', 'site_address'),
  column('status'),
  column('outcome', 'closedOutcome'),
  column('started', 'startedOn'),
  column('ended', 'endedOn'),
  dayColumn('created', 'createdAt'),
  dayColumn('paused', 'pausedAt'),
  dayColumn('closed', 'closedAt'),
]

export const projectRecord = record('Project', (body) => body, PROJECT_RECORD_COLUMNS, ({ id }) => [
  { keys: ['profile', 'profileVersion', 'profileDisplay', 'profileUpdatedAt'], call: callOfRoute('project-profile-get', { params: { id: String(id) } }) },
])

export const projects: Chosen = (body) => {
  if (!Array.isArray(body.result)) return null
  const similar = recordsIn(body.similar)
  if (similar.length > 0) return { noun: 'projects', head: [oneLine(String(body.note))], rows: similar, columns: PROJECT_COLUMNS }
  const rows = recordsIn(body.result)
  return rows.some((row) => 'profile' in row) ? null : { noun: 'projects', rows, columns: PROJECT_COLUMNS }
}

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

const displayedOverview: Chosen = (body) => {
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

function shaped(route: string, noun: string, body: Row): Layout {
  const { head, sections, links } = shapeOf(body, nounOfRoute(route))
  return { noun, rows: [], columns: [], head: [head], sections, notes: links }
}

const lineOf = (label: string, call: DoorCall): string => `${label}: ${callText(call)}`

const MEMBER_COLUMNS = [column('userId'), column('name'), column('role')]

const MEMBER_ID_COLUMNS = [...MEMBER_COLUMNS, column('email'), column('organizationMembershipId'), column('roleAssignmentId'), column('officeAccess')]

const EVERYONE = 'organization'

const PARTICIPANTS = 'project participants: client, planners, consultants, contact persons'

const namedInFiles = (projectId: unknown): string[] =>
  typeof projectId === 'string'
    ? [lineOf('Firms and people named only in the project’s files are not listed here', { name: 'knowledge-search', input: { query: PARTICIPANTS, shelf: 'project', projectId } })]
    : []

export const recordedPeople: Chosen = (body, call) => ({
  ...shaped('project-record-get', 'people', body),
  calls: namedInFiles(call.input.projectId),
})

export const projectMembers: Chosen = (body, call) => {
  const { cursor: _cursor, ...asked } = call.input
  const everyone: Elsewhere = { keys: MEMBER_ID_COLUMNS.flatMap(({ keys }) => keys), call: { ...call, input: { ...asked, scope: EVERYONE } } }
  return list('members', 'people', asked.scope === EVERYONE ? MEMBER_ID_COLUMNS : MEMBER_COLUMNS, () => ({
    ...(isEmpty(body.viewerUserId) ? {} : { aside: ['viewerUserId'] }),
    elsewhere: asked.scope === EVERYONE ? [] : [everyone],
    calls: asked.scope === EVERYONE ? [] : namedInFiles(asked.projectId),
  }))(body, call)
}

function membersPart(projectId: string, members: Row): Partial<Layout> {
  const people = recordsIn(members.people)
  if (people.length === 0) return { facts: ['Members: no one holds a role on this project.'] }
  const total = totalOf(members) ?? people.length
  const count = total > people.length ? `${people.length} of ${total}` : String(total)
  const cursor = members.nextCursor
  return {
    sections: [sharedInLead(table(people, MEMBER_COLUMNS, `Members (${count}):`))],
    calls: typeof cursor === 'string' ? [lineOf('More', callOfRoute('project-member-list', { params: { id: projectId }, query: { cursor } }))] : [],
  }
}

function withheldPart(projectId: string, why: string): Partial<Layout> {
  return {
    facts: [oneLine(why)],
    calls: [lineOf('The people on its record', callOfRoute('project-record-get', { params: { id: projectId } }))],
  }
}

export const overview: Chosen = ({ members, membersWithheld, ...project }, call) => {
  const projectId = String(project.id)
  const part = isRecord(members) ? membersPart(projectId, members) : typeof membersWithheld === 'string' ? withheldPart(projectId, membersWithheld) : null
  if (!part) return displayedOverview(project, call)
  const layout = displayedOverview(project, call) ?? shaped('project-overview-get', 'key facts', project)
  return {
    ...layout,
    facts: [...(layout.facts ?? []), ...(part.facts ?? [])],
    sections: [...(part.sections ?? []), ...(layout.sections ?? [])],
    calls: part.calls,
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

export const classification: Chosen = (body) => {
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
