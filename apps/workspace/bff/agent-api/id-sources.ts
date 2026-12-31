import type { DoorCall } from './call-text'
import { foldedName } from './near-name'

const DOCUMENTS = 'document-list or workspace-search'
const PROJECTS = 'project-list'
const PEOPLE = 'people-list `of: organization`'

const SOURCES: Readonly<Record<string, string>> = {
  annotationId: 'issue-get `view: list`',
  annotationIds: 'issue-get `view: list`',
  changeId: 'cad-change `act: preview`',
  captureId: 'platform-knowledge-citation-capture',
  conversationId: 'conversation-get `view: list`',
  countryId: 'knowledge-get `view: coverage`',
  decisionId: 'project-get `view: decisions`',
  documentId: DOCUMENTS,
  documentIds: DOCUMENTS,
  entityId: 'the list of what is held: project-list, document-list, conversation-get `view: list` or people-list `of: organization`',
  folderId: 'folder-list',
  folderIds: 'folder-list',
  ifMatch: 'document-version-get `view: list` (its `contentHash`)',
  itemIds: 'inbox-get `view: list`',
  jobId: 'project-get `view: intake`',
  linkId: 'people-list `of: review-guests`',
  mailId: 'mail-get `view: held`',
  messageId: 'conversation-get `view: messages`',
  modelId: 'bim-model-get `view: list`',
  organizationId: 'platform-overview-get',
  organizationMembershipId: 'people-list `of: project-members` with `scope: organization`',
  projectId: PROJECTS,
  projectIds: PROJECTS,
  proposedIds: 'project-check `check: cleanup`',
  resourceId: 'the list of that kind: project-list, document-list, conversation-get `view: list` or task-get `view: list`',
  ruleId: 'bim-check-get `view: list`',
  serverId: 'organization-get `view: file-servers`',
  sourceId: 'platform-knowledge-source-status',
  subjectId: 'organization-get `view: budgets`',
  subjectUserId: 'people-list `of: shares`',
  territoryId: 'knowledge-get `view: site`',
  userId: PEOPLE,
  versionId: 'document-revision-get `view: list`',
  workId: 'law-lookup',
}

const NAME_SEARCHES: Readonly<Record<string, { readonly operation: string; readonly field: string }>> = {
  [DOCUMENTS]: { operation: 'workspace-search', field: 'query' },
  [PROJECTS]: { operation: 'project-list', field: 'nameContains' },
}

const NEW_IDS: Readonly<Record<string, string>> = {
  'conversation-change.id': 'an id you choose: `s_` and a fresh UUID, its dashes as underscores',
  'conversation-message-change.messageId': 'an id you choose: a fresh UUID',
  'document-upload-batch.id': 'an id you choose: a fresh UUID',
}

const NAMES_AN_OPERATION = /\b[a-z]+-(?:[a-z]+-)*(?:get|list|find|search|start|change|upload|open|create|ask|read|lookup|run|query|batch)\b/

export const isIdField = (name: string): boolean => /(^id$|Ids?$)/.test(name)

const aboutDocuments = (operation: string, description: string): boolean => /document/i.test(description) || /^(?:document|drawing)-/.test(operation)

export function sourceWords(operation: string, name: string, description: string): string | undefined {
  if ((!isIdField(name) && name !== 'ifMatch') || NAMES_AN_OPERATION.test(description)) return undefined
  const chosen = NEW_IDS[`${operation}.${name}`]
  if (chosen) return chosen
  if (SOURCES[name]) return `from ${SOURCES[name]}`
  return aboutDocuments(operation, description) ? `from ${DOCUMENTS}` : undefined
}

const SEVERAL_WORDS = /\p{L}{2}.*\s|\s.*\p{L}{2}/u
const PROPER_NOUN = /^(?=.*\p{Ll})\p{Lu}[\p{L}\p{M}.'’&-]+$/u
const FILE_NAME = /\p{L}.*\.[a-z]{3,4}$/iu
const PLACEHOLDER = /[<>{}$]/
const LONGEST_NAME = 200
const SHELVES: ReadonlySet<string> = new Set(['office', 'officeshelf', 'personal', 'personalshelf', 'project', 'session', 'base'])

export function isPlainlyAName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > LONGEST_NAME || PLACEHOLDER.test(value) || SHELVES.has(foldedName(value))) return false
  return [SEVERAL_WORDS, PROPER_NOUN, FILE_NAME].some((name) => name.test(value.trim()))
}

export function searchForName(operation: string, name: string, description: string, value: unknown): DoorCall | undefined {
  if (!isIdField(name) || NEW_IDS[`${operation}.${name}`] || !isPlainlyAName(value)) return undefined
  const source = SOURCES[name] ?? (name === 'id' && aboutDocuments(operation, description) ? DOCUMENTS : undefined)
  const search = source === undefined ? undefined : NAME_SEARCHES[source]
  return search && { name: search.operation, input: { [search.field]: value.trim() } }
}
