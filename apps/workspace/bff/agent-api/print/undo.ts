import { type AskState, isTerminalAskState } from '@/lib/agent-asks/ask-wire'
import type { OperationName } from '../catalog'
import type { OperationInput } from '../dispatch'
import { isRecord } from '../json-record'
import type { Row } from './cell'

export interface RouteCall {
  readonly route: OperationName
  readonly input: OperationInput
}

interface Made {
  readonly sent: Row
  readonly body: Row
  readonly params: Readonly<Record<string, string>>
}

type Next = OperationName | ((made: Made) => Partial<RouteCall> | null)
type NextTable = Partial<Record<OperationName, Next>>

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

const inner = (body: Row): Row[] => Object.values(body).filter(isRecord)

export function idOf(body: Row, key: string): string | null {
  const named = [body, ...inner(body)].map((record) => text(record[key])).find((value) => value !== null)
  return named ?? text(body.id) ?? inner(body).map((record) => text(record.id)).find((id) => id !== null) ?? (key === 'id' ? text(body.documentId) : null)
}

const isOver = (body: Row): boolean => typeof body.state === 'string' && isTerminalAskState(body.state as AskState)

const uploaded = ({ sent, body }: Made): Partial<RouteCall> | null => {
  const fields = isRecord(sent.fields) ? sent.fields : {}
  if (body.unchanged === true || (fields.onConflict ?? 'refuse') !== 'refuse' || fields.revisionOf) return null
  return { route: 'document-bin' }
}

/** Only what is new in the project goes to its bin: a file that was there before stays. */
const keptFromServer = ({ body }: Made): Partial<RouteCall> | null => {
  const documentIds = (Array.isArray(body.files) ? body.files : []).filter(isRecord).flatMap(({ status, documentId }) => (status === 'kept' ? (text(documentId) ?? []) : []))
  if (documentIds.length === 0) return null
  return documentIds.length === 1 ? { route: 'document-bin', input: { params: { id: documentIds[0] } } } : { route: 'document-bin-run-start', input: { body: { documentIds } } }
}

/** Follows and stops a run by the project it belongs to and its own id. */
const keepRun = (route: OperationName) => ({ body, params }: Made): Partial<RouteCall> => ({ route, input: { params: { id: params.id, runId: String(body.id) } } })
const keepRunOf = keepRun('server-files-keep-run-get')

const noteWritten = ({ sent, body }: Made): Partial<RouteCall> | null => {
  const scope = text(sent.scope)
  if (body.created === false) return null
  if (scope === 'personal') return { route: 'personal-memory-delete' }
  if (scope === 'project' && typeof sent.projectId === 'string') {
    const itemId = idOf(body, 'itemId')
    return itemId ? { route: 'project-memory-delete', input: { params: { id: sent.projectId, itemId } } } : null
  }
  return null
}

const restoreAll = ({ body }: Made): Partial<RouteCall> => ({ route: 'inbox-restore-all', input: { body: { archivedAt: body.archivedAt } } })

export const UNDO: NextTable = {
  'project-create': ({ body }) => ({ route: 'project-delete', input: { params: { id: String(body.id) }, body: { confirmName: body.name } } }),
  'project-delete': 'project-restore',
  'project-person-add': 'project-person-delete',
  'document-archive': 'document-unarchive',
  'document-unarchive': 'document-archive',
  'document-bin': 'document-restore',
  'document-restore': 'document-bin',
  'document-upload': uploaded,
  'wiki-add': 'document-bin',
  'wiki-duplicate': ({ body }) => (isRecord(body.page) ? { route: 'document-bin', input: { params: { id: String(body.page.id) } } } : null),
  'document-bin-run-start': 'document-bin-run-restore',
  'document-copy-run-start': 'document-copy-run-undo',
  'document-move-run-start': 'document-move-run-undo',
  'document-role-declare': ({ body }) => (Array.isArray(body.replaced) && body.replaced.length > 0 ? null : { route: 'document-role-clear' }),
  'root-sort-run-apply': 'root-sort-run-undo',
  'office-shelf-root-sort-start': 'root-sort-run-cancel',
  'project-root-sort-start': 'root-sort-run-cancel',
  'saved-search-create': 'saved-search-delete',
  'office-shelf-folder-create': 'office-shelf-folder-delete',
  'office-shelf-folder-delete': ({ body }) => (body.purgeAfter ? { route: 'office-shelf-folder-restore' } : null),
  'office-shelf-folder-restore': 'office-shelf-folder-delete',
  'personal-shelf-folder-create': 'personal-shelf-folder-delete',
  'personal-shelf-folder-delete': 'personal-shelf-folder-restore',
  'personal-shelf-folder-restore': 'personal-shelf-folder-delete',
  'project-folder-create': 'project-folder-delete',
  'project-folder-delete': 'project-folder-restore',
  'project-folder-restore': 'project-folder-delete',
  'inbound-mail-address-create': 'inbound-mail-address-delete',
  'mail-import-start': 'mail-import-cancel',
  'mail-thread-follow': ({ body }) => (body.renewed === true ? null : { route: 'mail-thread-unfollow' }),
  'mail-thread-unfollow': 'mail-thread-follow',
  'annotation-create': 'annotation-delete',
  'annotation-photo-upload': 'annotation-photo-delete',
  'annotation-reply-create': 'annotation-reply-delete',
  'annotation-set-aside': 'annotation-set-aside-undo',
  'document-version-fork': ({ body }) => ({ route: 'document-version-discard', input: discardOf(body) }),
  'document-version-submit': 'document-version-withdraw',
  'drawing-calibration-set': 'drawing-calibration-withdraw',
  'review-guest-invite': 'review-guest-link-revoke',
  'agent-ask-create': ({ body }) => (isOver(body) ? {} : { route: 'agent-ask-cancel' }),
  'answer-feedback-submit': ({ sent }) => ({ route: 'answer-feedback-retract', input: { query: { messageId: sent.messageId } } }),
  'conversation-create': 'conversation-delete',
  'assignment-add': ({ sent, params }) => ({ route: 'assignment-remove', input: { params, query: { userId: sent.userId } } }),
  'inbox-archive-all': restoreAll,
  'inbox-item-archive': 'inbox-item-restore',
  'inbox-item-restore': 'inbox-item-archive',
  'inbox-item-mark-read': ({ sent }) => (Array.isArray(sent.itemIds) ? { route: 'inbox-item-mark-unread', input: { body: { itemIds: sent.itemIds } } } : null),
  'inbox-item-mark-unread': ({ sent }) => ({ route: 'inbox-item-mark-read', input: { body: { itemIds: sent.itemIds } } }),
  'memory-note-create': noteWritten,
  'task-create': 'task-delete',
  'task-delegate': ({ body, params }) => {
    const taskId = text(body.taskId)
    return taskId ? { route: 'task-delete', input: { params: { ...params, taskId } } } : null
  },
  'task-run-start': 'task-run-cancel',
  'skill-category-create': 'skill-category-delete',
  'skill-create': 'skill-delete',
  'base-knowledge-propose': 'base-knowledge-unlist',
  'bim-check-confirm': ({ sent, params }) => ({ route: 'bim-check-withdraw', input: { params, body: { ruleId: sent.ruleId, modelId: sent.modelId } } }),
  'design-system-create': 'design-system-delete',
  'organization-role-create': 'organization-role-delete',
  'hold-create': 'hold-release',
  'server-files-keep': keptFromServer,
  'server-files-keep-run-start': keepRun('server-files-keep-run-stop'),
  'server-folder-link': ({ sent, params }) => ({ route: 'server-folder-unlink', input: { params, body: sent } }),
  'server-folder-unlink': ({ sent, params }) => ({ route: 'server-folder-link', input: { params, body: sent } }),
}

/** What only the person takes back, and where. */
export const UNDONE_BY_THE_PERSON: Partial<Record<OperationName, string>> = { 'wiki-edit': 'on the page, beside when it was saved' }

export const REPLACES_WITHOUT_SAYING: ReadonlySet<string> = new Set<OperationName>(['sharing-grant-add', 'project-member-add'])

export const FOLLOW: NextTable = {
  'document-bin-run-start': 'document-bin-run-get',
  'document-copy-run-start': 'document-copy-run-get',
  'server-files-keep-run-start': keepRunOf,
  'server-files-keep-run-continue': keepRunOf,
  'document-move-run-start': 'document-move-run-get',
  'bin-entry-run-start': 'bin-entry-run-get',
  'office-shelf-root-sort-start': 'root-sort-run-get',
  'project-root-sort-start': 'root-sort-run-get',
  'root-sort-run-apply': 'root-sort-run-get',
  'agent-ask-create': ({ body }) => (isOver(body) ? null : { route: 'agent-ask-get' }),
  'task-run-start': 'task-run-get',
  'task-delegate': ({ body, params }) => {
    const runId = text(body.runId)
    return runId ? { route: 'task-run-get', input: { params: { ...params, runId } } } : null
  },
}

function discardOf(body: Row): OperationInput {
  const version = isRecord(body.version) ? body.version : {}
  return { params: { id: String(version.documentId), versionId: String(version.id) }, body: { ifMatch: version.contentHash } }
}

export function nextOf(table: NextTable, route: string, made: Made): Partial<RouteCall> | null {
  const next = table[route as OperationName]
  if (next === undefined) return null
  return typeof next === 'string' ? { route: next } : next(made)
}
