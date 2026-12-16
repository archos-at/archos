import type { Translator } from '@/i18n'
import type { StoredAction } from '@/lib/conversations/message-provenance'

export interface OperationWording {
  step: string
  phrase: string
}

const NOTE_SAVE: OperationWording = { step: 'note', phrase: 'noteSave' }
const NOTES_READ: OperationWording = { step: 'note', phrase: 'notesRead' }
const NOTE_DELETE: OperationWording = { step: 'note', phrase: 'noteDelete' }
const TASK_CREATE: OperationWording = { step: 'task', phrase: 'taskCreate' }
const TASKS_READ: OperationWording = { step: 'task', phrase: 'tasksRead' }
const ANNOTATIONS_READ: OperationWording = { step: 'annotations', phrase: 'annotationsRead' }
const ANNOTATIONS_SET: OperationWording = { step: 'annotations', phrase: 'annotationsSet' }
const OTHER_PROJECTS: OperationWording = { step: 'otherProjects', phrase: 'otherProjects' }

export const OPERATION_WORDING: Readonly<Record<string, OperationWording>> = {
  'memory-note-create': NOTE_SAVE,
  'personal-memory-create': NOTE_SAVE,
  'project-memory-create': NOTE_SAVE,
  'personal-memory-list': NOTES_READ,
  'project-memory-list': NOTES_READ,
  'memory-get': NOTES_READ,
  'personal-memory-forget': NOTE_DELETE,
  'personal-memory-delete': NOTE_DELETE,
  'project-memory-delete': NOTE_DELETE,
  'task-create': TASK_CREATE,
  'task-delegate': TASK_CREATE,
  'task-list': TASKS_READ,
  'task-get': TASKS_READ,
  'task-run-get': TASKS_READ,
  'project-task-run-list': TASKS_READ,
  'issue-get': ANNOTATIONS_READ,
  'annotation-list': ANNOTATIONS_READ,
  'annotation-get': ANNOTATIONS_READ,
  'annotation-create': ANNOTATIONS_SET,
  'annotation-batch-create': ANNOTATIONS_SET,
  'issue-import': ANNOTATIONS_SET,
  'annotation-update': { step: 'annotations', phrase: 'annotationsUpdate' },
  'annotation-delete': { step: 'annotations', phrase: 'annotationsDelete' },
  'annotation-reply-create': { step: 'annotations', phrase: 'annotationsReply' },
  'bim-model-query': { step: 'model', phrase: 'modelQuery' },
  'conversation-draft-file': { step: 'filing', phrase: 'draftFiled' },
  'cross-project-search': OTHER_PROJECTS,
  'cross-project-brief': OTHER_PROJECTS,
  'cross-project-projects': OTHER_PROJECTS,
}

export const operationWording = (
  action: Pick<StoredAction, 'verb' | 'target'>
): OperationWording | null =>
  action.verb === 'workspace' && action.target ? (OPERATION_WORDING[action.target.trim()] ?? null) : null

export const workspaceReadName = (t: Translator, operation: string, title?: string): string => {
  if (title) return title
  const wording = operationWording({ verb: 'workspace', target: operation })
  return wording
    ? t(`thinking.work.operation.${wording.phrase}.done`)
    : t('thinking.node.workspaceRead')
}
