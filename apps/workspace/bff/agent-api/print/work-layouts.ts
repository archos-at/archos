import { isRecord } from '../json-record'
import { callOfRoute, callText, type DoorCall } from './call'
import { isEmpty, type Row } from './cell'
import { at, type Chosen, column, countOf, dayColumn, namesOf, onlyFrom, totalOf } from './layout'
import { moreFollow, words } from './shape'
import { recordsIn } from './table'

export const WAITING_ON_COLUMNS = [
  column('id'),
  column('asked', ['excerpt', 'subject', 'type']),
  column('of', 'people', (row) => namesOf(row.people)),
  column('project', 'projectName'),
  dayColumn('since', 'since'),
  column('due', 'dueOn'),
  column('can remind', 'canRemind'),
]

export const INBOX_COLUMNS = [
  column('id'),
  column('what', 'type'),
  column('about', ['subject', 'excerpt']),
  column('project', 'projectName'),
  column('thing', ['resourceType', 'resourceId'], (row) => [row.resourceType, row.resourceId].filter((part) => !isEmpty(part)).join(':')),
  column('state'),
  dayColumn('when', 'updatedAt'),
]

export const RUN_COLUMNS = [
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

export const TEMPLATE_COLUMNS = [
  column('id'),
  column('name'),
  column('from', 'source'),
  column('category'),
  column('skill', 'skillName'),
  column('cadence'),
  column('used by', 'usedBy'),
  column('may edit', 'canEdit'),
]

export const MARK_COLUMNS = [
  column('id'),
  column('words', 'body'),
  column('kind'),
  column('document', 'documentName'),
  column('documentId'),
  column('project', ['projectName', 'shelf'], (row) => row.projectName ?? (isEmpty(row.projectId) && !isEmpty(row.shelf) ? words(String(row.shelf)) : null)),
  column('projectId'),
  column('page'),
  column('assigned', 'assigneeName'),
  column('due', 'dueOn'),
  column('by', 'createdByName'),
  column('status'),
  column('replies', 'replies', (row) => recordsIn(row.replies).length || null),
]

function alsoWaitingLine(waiting: unknown, call: DoorCall): string[] {
  if (!isRecord(waiting)) return []
  const kinds = [
    ...countOf(waiting.reviews, 'review', 'reviews'),
    ...countOf(waiting.taskRuns, 'task run', 'task runs'),
    ...countOf(waiting.otherRequests, 'other request', 'other requests'),
  ]
  if (kinds.length === 0) return ['Nothing else waits for the person: no review, task run or other request.']
  const projectId = at(call.input, 'projectId')
  const query = { filter: 'requests', ...(typeof projectId === 'string' ? { projectId } : {}) }
  return [`Also waiting for the person and not listed here: ${kinds.join(', ')}. They are in: ${callText(callOfRoute('inbox-list', { query }))}`]
}

export const projectIssues: Chosen = (body, call) =>
  Array.isArray(body.marks)
    ? {
        noun: 'issues',
        total: totalOf(body),
        rows: [...recordsIn(body.issues).map((issue) => ({ ...issue, documentName: 'none, from an answer: issue-get view project-one' })), ...recordsIn(body.marks)],
        columns: MARK_COLUMNS,
        more: moreFollow(body),
        facts: [
          ...onlyFrom(body, 'issues that changed'),
          ...alsoWaitingLine(body.alsoWaiting, call),
          ...(typeof body.issuesNotListed === 'number' && body.issuesNotListed > 0
            ? [`${body.issuesNotListed} more issues from an answer are not listed: narrow by assignee, due or since.`]
            : []),
          ...(body.restricted === true ? ['Some of these documents are in a folder that not everyone in the project may open.'] : []),
        ],
      }
    : null

export const projectIssue: Chosen = (body) => {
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

const NOT_HOLDING: Readonly<Record<string, string>> = { unconfirmed: 'not confirmed, does not hold yet', outdated: 'no longer holds', not_decided: 'not decided after all' }

const replacing = (links: unknown): string =>
  recordsIn(links)
    .map((link) => `${link.number === null ? 'an internal decision' : `no. ${String(link.number)}`}${link.appliesTo ? ` for ${String(link.appliesTo)}` : ''}`)
    .join(', ')

const DECISION_COLUMNS = [
  column('no.', 'number'),
  column('decision', 'statement'),
  column('standing', 'standing', (row) => NOT_HOLDING[String(row.standing)] ?? (row.standing === 'confirmed' ? 'holds' : row.standing)),
  column('folder'),
  column('decided by', 'decidedByName'),
  column('proof', 'withoutProof', (row) => (row.withoutProof === true ? 'no document shows it' : '')),
  column('on', 'decidedOn'),
  column('waits for', 'askedName', (row) => (row.returnedAt ? row.createdByName : row.askedName)),
  column('applies to', 'appliesTo'),
  column('reason'),
  column('replaces', 'replaces', (row) => replacing(row.replaces)),
  column('already holds beside it', 'alongside', (row) => replacing(row.alongside)),
  column('may be reminded of', 'may', (row) => (isRecord(row.may) && row.may.remind === true ? 'yes' : '')),
  column('replaced by', 'replacedBy', (row) => replacing(row.replacedBy)),
  column('holds in its place now', 'nowHolds', (row) => replacing(row.nowHolds)),
  column('with it', 'sources', (row) => recordsIn(row.sources).filter((source) => source.state).map(lyingWith).join(', ')),
  column('revision'),
  column('id'),
]

export const decisions: Chosen = (body) =>
  Array.isArray(body.decisions)
    ? {
        noun: 'decisions',
        rows: recordsIn(body.decisions),
        columns: DECISION_COLUMNS,
        more: moreFollow(body),
      }
    : null

const COUNTED_NAMES = { parts: 'part of the project', officeFolders: 'folder in other projects' } as const

export const decisionFolders: Chosen = (body) => {
  if (!Array.isArray(body.folders) && !Object.keys(COUNTED_NAMES).some((field) => Array.isArray(body[field]))) return null
  const rows = [
    ...recordsIn(body.folders).map((row) => ({ ...row, kind: 'folder' })),
    ...Object.entries(COUNTED_NAMES).flatMap(([field, kind]) => recordsIn(body[field]).map((row) => ({ ...row, kind }))),
  ]
  return { noun: 'names', rows, columns: [column('name'), column('kind'), column('hold', 'holds'), column('not confirmed', 'unconfirmed'), column('open'), column('replaced'), column('outdated'), column('decisions', 'count')] }
}

const DOCUMENT_STATE: Readonly<Record<string, string>> = {
  changed: 'changed since it was attached',
  'in-bin': 'in the bin',
  deleted: 'deleted',
}

const lyingWith = (source: Row): string => {
  const name = source.documentName ?? (source.state === 'deleted' ? 'a document' : null)
  if (source.state && name === null) return 'a document the person may not open'
  const state = DOCUMENT_STATE[String(source.state)]
  return `${String(name)}${state ? ` (${state})` : ''}`
}

const saidAt = (source: Row): string =>
  [
    source.label,
    source.quote && `“${String(source.quote)}”`,
    source.state && lyingWith(source),
    source.documentId && `(document ${String(source.documentId)})`,
    source.state && `attached ${String(source.addedAt).slice(0, 10)}`,
    source.mayTakeOff === true && `source ${String(source.id)}`,
  ]
    .filter(Boolean)
    .join(', ')

const attachedThen = (what: string, names: unknown): string[] =>
  Array.isArray(names) && names.length > 0 ? [`${what}: ${names.map((name) => (name === null ? 'a document the person may not open' : String(name))).join(', ')}`] : []

const doneTo = (event: Row): string => {
  const before = Object.entries(isRecord(event.before) ? event.before : {}).map(([field, was]) => `${field} was ${was === null ? 'empty' : `“${String(was)}”`}`)
  const replacedBefore = replacing(event.replacedBefore)
  return [
    `${String(event.at)}, ${event.byAgent === true ? 'the agent for ' : ''}${String(event.byName ?? 'someone')}: ${words(String(event.act))}`,
    ...before,
    ...(replacedBefore ? [`replaced ${replacedBefore} until then`] : []),
    ...attachedThen('attached', event.attached),
    ...attachedThen('taken off', event.takenOff),
  ].join('; ')
}

export const decision: Chosen = (body) => {
  if (!isRecord(body.decision)) return null
  const { decision: one } = body
  const sources = recordsIn(one.sources).map(saidAt).filter(Boolean)
  const history = recordsIn(body.history).map(doneTo)
  return {
    noun: 'decision',
    rows: [one],
    columns: DECISION_COLUMNS,
    facts: [
      `Its file: ${String(one.path)}`,
      ...(one.confirmedAt ? [`Confirmed by ${String(one.confirmedByName ?? 'somebody')} on ${String(one.confirmedAt).slice(0, 10)}.`] : []),
      ...(one.question ? [`It answers the question “${String(one.question)}”.`] : []),
      ...(one.internal === true ? [`Internal: only the people it names read it.`] : []),
    ],
    sections: [
      ...(sources.length > 0 ? [{ lead: 'Where it was said and what lies with it:', blocks: sources }] : []),
      ...(history.length > 0 ? [{ lead: 'What was done to it, newest first:', blocks: history }] : []),
    ],
  }
}
