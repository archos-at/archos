export interface Call {
  readonly name: string
  readonly input?: unknown
}

export interface WrongCall {
  readonly label: string
  readonly send: Call
  readonly right?: Call
  readonly names?: readonly string[]
}

const DOC = '11111111-1111-4111-8111-111111111111'
const PROJECT = '22222222-2222-4222-8222-222222222222'
const ISSUE = '33333333-3333-4333-8333-333333333333'
const FOLDER = '44444444-4444-4444-8444-444444444444'
const VERSION = '55555555-5555-4555-8555-555555555555'
const CHAT = 's_66666666_6666_4666_8666_666666666666'

const healed = (label: string, name: string, input: unknown, right: unknown, names?: readonly string[]): WrongCall => ({
  label,
  send: { name, input },
  right: { name, input: right },
  ...(names ? { names } : {}),
})

const named = (label: string, name: string, input: unknown, names: readonly string[]): WrongCall => ({ label, send: { name, input }, names })

const RENAMED = { act: 'rename', id: DOC, displayName: 'Site notes' }

const WRONG_NAMES: readonly WrongCall[] = [
  healed('a name for the field displayName', 'document-update', { act: 'rename', id: DOC, name: 'Site notes' }, RENAMED, ['"name"', '"displayName"']),
  healed('a filename for the field displayName', 'document-update', { act: 'rename', id: DOC, filename: 'Site notes' }, RENAMED, ['"filename"']),
  healed('a title for the field displayName', 'document-update', { act: 'rename', params: { id: DOC }, body: { title: 'Site notes' } }, RENAMED, ['"title"']),
  healed('a name written in another case', 'document-update', { act: 'rename', id: DOC, display_name: 'Site notes' }, RENAMED),
  healed('a misspelt field', 'document-update', { act: 'rename', id: DOC, displayNme: 'Site notes' }, RENAMED),
  healed('documentId for id', 'document-update', { act: 'rename', documentId: DOC, displayName: 'Site notes' }, RENAMED, ['"documentId"', '"id"']),
  healed('an underscore in documentId for id', 'document-version-get', { view: 'list', document_id: DOC }, { view: 'list', id: DOC }),
  healed('issueId for annotationId', 'issue-get', { view: 'one', id: DOC, issueId: ISSUE }, { view: 'one', id: DOC, annotationId: ISSUE }),
  healed('a comment for the field note', 'issue-change', { act: 'update', id: DOC, annotationId: ISSUE, status: 'resolved', comment: 'Door is fitted.' }, { act: 'update', id: DOC, annotationId: ISSUE, status: 'resolved', note: 'Door is fitted.' }),
  healed('a text for the body of a reply', 'issue-comment-change', { act: 'add', id: DOC, annotationId: ISSUE, text: 'Seen on site.' }, { act: 'add', id: DOC, annotationId: ISSUE, body: 'Seen on site.' }),
  healed('a title for a task’s name', 'task-change', { act: 'create', projectId: PROJECT, title: 'Weekly check', prompt: 'Check the plans.' }, { act: 'create', projectId: PROJECT, name: 'Weekly check', prompt: 'Check the plans.' }),
  healed('conversationId for id', 'conversation-get', { view: 'messages', conversationId: CHAT }, { view: 'messages', id: CHAT }),
]

const WRONG_PLACES: readonly WrongCall[] = [
  healed('an id in the body', 'document-update', { act: 'rename', body: { id: DOC, displayName: 'Site notes' } }, RENAMED, ['"id"']),
  healed('a body field among the params', 'document-update', { act: 'rename', params: { id: DOC, displayName: 'Site notes' } }, RENAMED),
  healed('the act inside the body', 'document-update', { id: DOC, body: { act: 'rename', displayName: 'Site notes' } }, RENAMED, ['act']),
  healed('a search word in the query string', 'workspace-search', { query: { q: 'fire door' } }, { query: 'fire door' }, ['"q"']),
  healed('a body sent as text', 'document-update', { act: 'rename', id: DOC, body: '{"displayName":"Site notes"}' }, RENAMED),
  healed('the whole input sent as text', 'document-update', JSON.stringify(RENAMED), RENAMED),
  healed('a field of the passage beside it', 'annotation-create', { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.', exact: 'door width' }, { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.', passage: { exact: 'door width' } }),
  healed('a folder beside the upload’s fields', 'document-upload', { as: 'file', shelf: PROJECT, files: [{ name: 'note.txt', contentBase64: 'aGk=' }], folderId: FOLDER }, { as: 'file', shelf: PROJECT, files: [{ name: 'note.txt', contentBase64: 'aGk=' }], fields: { folderId: FOLDER } }),
  healed('a filter beside the filters', 'workspace-search', { query: 'fire door', currentOnly: true }, { query: 'fire door', filters: { currentOnly: true } }),
]

const TOO_SIMPLE: readonly WrongCall[] = [
  healed('a passage as plain text', 'annotation-create', { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.', passage: 'door width' }, { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.', passage: { exact: 'door width' } }, ['"passage"']),
  healed('a quote inside the passage', 'annotation-create', { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.', passage: { quote: 'door width' } }, { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.', passage: { exact: 'door width' } }, ['"passage.quote"', '"passage.exact"']),
  healed('a number as text', 'annotation-create', { id: DOC, page: '1', shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.' }, { id: DOC, page: 1, shape: 'point', x: 0.5, y: 0.5, body: 'Too narrow.' }, ['"page"']),
  healed('a single tag for a list', 'document-update', { act: 'tags', id: DOC, tags: 'fire' }, { act: 'tags', id: DOC, tags: ['fire'] }, ['"tags"']),
  healed('a name as the only entry of a list', 'document-find', { mode: 'name', shelf: PROJECT, name: 'plan.pdf' }, { mode: 'name', shelf: PROJECT, names: ['plan.pdf'] }),
  healed('a choice in capitals', 'issue-change', { act: 'update', id: DOC, annotationId: ISSUE, status: 'Resolved', note: 'Done.' }, { act: 'update', id: DOC, annotationId: ISSUE, status: 'resolved', note: 'Done.' }, ['"status"']),
  healed('a flag as text', 'memory-change', { act: 'create', scope: 'project', projectId: PROJECT, kind: 'decision', content: 'Timber.', pinned: 'true' }, { act: 'create', scope: 'project', projectId: PROJECT, kind: 'decision', content: 'Timber.', pinned: true }),
  healed('an empty optional id', 'proposal-get', { view: 'list', projectId: '' }, { view: 'list' }),
  healed('a limit past the most', 'conversation-get', { view: 'messages', id: CHAT, limit: 100_000 }, { view: 'messages', id: CHAT, limit: 200 }),
]

const WRONG_VALUES: readonly WrongCall[] = [
  healed('an act that repeats the operation', 'issue-comment-change', { act: 'comment-add', id: DOC, annotationId: ISSUE, body: 'Seen.' }, { act: 'add', id: DOC, annotationId: ISSUE, body: 'Seen.' }, ['comment-add']),
  healed('a misspelt act', 'document-update', { ...RENAMED, act: 'renam' }, RENAMED),
  healed('an act called action', 'document-update', { action: 'rename', id: DOC, displayName: 'Site notes' }, RENAMED),
  healed('no act, where the fields fit one only', 'document-update', { id: DOC, displayName: 'Site notes' }, RENAMED),
  healed('a flag that repeats the act', 'document-update', { act: 'archive', id: DOC, archived: true }, { act: 'archive', id: DOC }, ['"archived"']),
  healed('a verb with the same meaning', 'folder-change', { act: 'add', shelf: PROJECT, name: 'Details' }, { act: 'create', shelf: PROJECT, name: 'Details' }),
  named('an act nobody can guess', 'issue-change', { act: 'resolve', id: DOC, annotationId: ISSUE }, ['resolve', 'update', 'remind']),
  named('a view that does not exist', 'document-get', { view: 'everything', id: DOC }, ['everything', 'preview']),
  named('no set where several fit', 'project-update', { id: PROJECT }, ['set', 'status']),
]

const SHELVES: readonly WrongCall[] = [
  healed('the word office for the office shelf', 'folder-list', { view: 'folders', shelf: 'office' }, { view: 'folders', shelf: 'office_shelf' }, ['shelf']),
  healed('a shelf where the id is enough', 'document-update', { ...RENAMED, shelf: PROJECT }, RENAMED, ['"shelf"']),
  named('a shelf nobody knows in a search', 'knowledge-search', { query: 'stair width', shelf: 'base_knowledge' }, ['base_knowledge', '"base"', 'office_shelf', 'project-list']),
  named('a shelf nobody knows in a list', 'document-list', { view: 'documents', shelf: 'base_knowledge' }, ['base_knowledge', 'office_shelf', 'project-list']),
  named('no shelf', 'folder-list', { view: 'folders' }, ['shelf', 'project-list', 'office_shelf']),
]

const MISSING: readonly WrongCall[] = [
  healed('a project’s models without the view', 'bim-model-get', { projectId: PROJECT }, { view: 'list', projectId: PROJECT }, ['"modelId"']),
  named('no conversation id', 'conversation-get', { view: 'one' }, ['"id"', 'conversation-get `view: list`']),
  named('no project id for a list', 'task-get', { view: 'list' }, ['"projectId"', 'project-list']),
  named('no document id', 'document-update', { act: 'rename', displayName: 'Site notes' }, ['"id"', 'workspace-search']),
  named('no folder to move to', 'document-update', { act: 'move', id: DOC }, ['"folderId"', 'folder-list']),
  named('no note for a change of status', 'issue-change', { act: 'update', id: DOC, annotationId: ISSUE, status: 'resolved' }, ['"note"']),
  named('no scope and kind of a note', 'memory-change', { act: 'create', content: 'Timber.' }, ['"scope"', '"kind"']),
  named('no version to approve', 'document-version-decide', { act: 'approve', id: DOC }, ['"versionId"', '"ifMatch"', 'document-version-get']),
]

const UNSURE: readonly WrongCall[] = [
  named('a field that means nothing here', 'document-update', { ...RENAMED, colour: 'red' }, ['"colour"', 'displayName']),
  named('a field nobody knows inside an entry', 'conversation-message-change', { act: 'add', id: CHAT, body: [{ id: VERSION, role: 'user', content: 'Hello', colour: 'red' }] }, ['[0].colour']),
  named('two values for one field', 'document-update', { act: 'rename', id: DOC, displayName: 'Site notes', body: { displayName: 'Plan' } }, ['"displayName"', 'twice']),
  named('a second id that differs from the first', 'document-update', { ...RENAMED, documentId: PROJECT }, ['"documentId"']),
]

const READS: readonly WrongCall[] = [
  healed('a query field for a law look-up is named query', 'law-lookup', { question: 'stair width' }, { query: 'stair width' }, ['"question"', '"query"']),
  healed('question for the query of a knowledge search', 'knowledge-search', { question: 'stair width', shelf: 'base' }, { query: 'stair width', shelf: 'base' }),
  healed('a filename for the document of a passage', 'passage-read', { projectId: PROJECT, document_name: 'plan.pdf', page: 2 }, { projectId: PROJECT, document: 'plan.pdf', page: 2 }),
  named('a filter a model query does not have', 'bim-model-query', { modelId: DOC, op: 'elements', filters: { colour: 'red' } }, ['"filters"']),
]

const WRONG_OPERATIONS: readonly WrongCall[] = [
  { label: 'a misspelt operation', send: { name: 'document-updat', input: RENAMED }, right: { name: 'document-update', input: RENAMED }, names: ['document-updat'] },
  { label: 'underscores in an operation', send: { name: 'document_update', input: RENAMED }, right: { name: 'document-update', input: RENAMED } },
  { label: 'an operation that became an act', send: { name: 'document-rename', input: { params: { id: DOC }, body: { displayName: 'Site notes' } } }, right: { name: 'document-update', input: RENAMED } },
  {
    label: 'a call inside a call',
    send: { name: 'call-operation', input: { name: 'project-list', input: { answerPage: 2 } } },
    right: { name: 'project-list', input: { answerPage: 2 } },
    names: ['inside itself'],
  },
  { label: 'an operation that does not exist', send: { name: 'spaceship-launch', input: {} }, names: ['search-operations'] },
]

export const WRONG_CALLS: readonly WrongCall[] = [
  ...WRONG_NAMES,
  ...WRONG_PLACES,
  ...TOO_SIMPLE,
  ...WRONG_VALUES,
  ...SHELVES,
  ...MISSING,
  ...UNSURE,
  ...READS,
  ...WRONG_OPERATIONS,
]
