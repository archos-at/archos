import { type VariantOfRoute, variantKey } from '../variants'

type ShelfRouteNames = { readonly project: string; readonly office: string }

export const MERGED_ROUTES = {
  'folder-list': {
    folders: { project: 'project-folder-list', office: 'office-shelf-folder-list' },
    bin: { project: 'project-folder-bin-list', office: 'office-shelf-folder-bin-list' },
  },
  'folder-change': {
    create: { project: 'project-folder-create', office: 'office-shelf-folder-create' },
    ensure: { project: 'project-folder-ensure', office: 'office-shelf-folder-ensure' },
    update: { project: 'project-folder-update', office: 'office-shelf-folder-update' },
    bin: { project: 'project-folder-delete', office: 'office-shelf-folder-delete' },
    restore: { project: 'project-folder-restore', office: 'office-shelf-folder-restore' },
    purge: { project: 'project-folder-bin-purge', office: 'office-shelf-folder-bin-purge' },
  },
  'document-version-get': {
    list: 'document-version-list',
    one: 'document-version-state-get',
    content: 'document-version-content-get',
    diff: 'document-version-diff',
  },
  'document-version-change': {
    fork: 'document-version-fork',
    restore: 'document-version-restore',
    edit: 'document-version-content-replace',
    submit: 'document-version-submit',
    withdraw: 'document-version-withdraw',
    approve: 'document-version-approve',
    reject: 'document-version-reject',
    'request-changes': 'document-version-request-changes',
    publish: 'document-version-publish',
    discard: 'document-version-discard',
  },
  'document-revision-get': {
    list: 'document-revision-list',
    one: 'document-revision-state-get',
    question: 'document-revision-question-get',
    changes: 'revision-changes-get',
    compare: 'document-revision-compare',
  },
  'document-revision-change': {
    link: 'document-revision-link-set',
    answer: 'document-revision-question-answer',
    align: 'revision-change-align',
    seen: 'revision-change-note',
  },
  'issue-get': {
    list: 'annotation-list',
    'project-list': 'project-annotation-list',
    one: 'annotation-get',
    photo: 'annotation-photo-get',
    viewpoint: 'annotation-viewpoint-get',
    'viewpoint-snapshot': 'annotation-viewpoint-snapshot-get',
    export: 'document-annotations-export',
    'project-export': 'project-annotations-export',
    bcf: 'model-marks-bcf-export',
    recheck: 'annotation-recheck',
    'site-photo-check': 'site-photo-check-get',
    'answer-draft': 'answer-annotation-draft',
    'unread-anchors': 'inbox-unread-anchor-list',
  },
  'issue-change': {
    create: 'annotation-create',
    'create-many': 'annotation-batch-create',
    update: 'annotation-update',
    delete: 'annotation-delete',
    'set-aside': 'annotation-set-aside',
    'set-aside-undo': 'annotation-set-aside-undo',
    remind: 'annotation-remind',
    'send-done': 'annotation-send-done',
    'import-bcf': 'model-marks-bcf-import',
    'site-photo-check': 'site-photo-check',
    'site-photo-decide': 'site-photo-proposal-decide',
    'from-answer': 'answer-annotation-create',
  },
  'issue-comment-change': {
    add: 'annotation-reply-create',
    reword: 'annotation-reply-update',
    'take-back': 'annotation-reply-delete',
    'photo-add': 'annotation-photo-upload',
    'photo-remove': 'annotation-photo-delete',
  },
  'review-get': {
    queue: 'document-review-list',
    round: 'drawing-review-get',
    meeting: 'review-meeting-get',
    'meeting-proposal': 'review-meeting-proposal-get',
    'minutes-draft': 'review-minutes-draft-get',
    minutes: 'review-minutes-get',
    'minutes-bcf': 'review-minutes-bcf',
    'bim-checks': 'bim-check-list',
    'bim-checks-export': 'bim-checks-export',
  },
  'review-change': {
    start: 'drawing-review-start',
    change: 'drawing-review-change',
    respond: 'drawing-review-respond',
    'meeting-start': 'review-meeting-start',
    'meeting-change': 'review-meeting-change',
    'meeting-record': 'review-meeting-record',
    'minutes-save': 'review-minutes-save',
    'bim-check-confirm': 'bim-check-confirm',
    'bim-check-withdraw': 'bim-check-withdraw',
  },
  'drawing-change': {
    'rooms-read': 'document-rooms-read',
    'rooms-keep': 'document-rooms-keep',
    'room-correct': 'document-room-update',
    'room-revert': 'document-room-correction-revert',
    calibrate: 'drawing-calibration-set',
    'calibration-withdraw': 'drawing-calibration-withdraw',
  },
  'conversation-get': {
    list: 'conversation-list',
    one: 'conversation-get',
    messages: 'conversation-message-list',
    'answer-trail': 'conversation-answer-trail-list',
    'message-changes': 'conversation-message-changes',
    'message-export': 'conversation-message-export',
    'message-usage': 'conversation-message-usage',
    awaiting: 'conversation-awaiting-get',
    files: 'session-document-list',
    draft: 'conversation-draft-get',
    'draft-bytes': 'conversation-draft-download',
    'draft-pdf': 'conversation-draft-rendition-get',
    votes: 'answer-feedback-list',
  },
  'conversation-change': {
    create: 'conversation-create',
    'open-for-document': 'document-thread-ensure',
    update: 'conversation-update',
    'mark-read': 'conversation-read-mark',
    'generate-title': 'conversation-title-generate',
    'release-mention': 'mention-request-release',
    delete: 'conversation-delete',
    'delete-all': 'conversation-delete-all',
  },
  'conversation-message-change': {
    add: 'conversation-message-add',
    update: 'conversation-message-update',
    vote: 'answer-feedback-submit',
    'vote-retract': 'answer-feedback-retract',
    'draft-file': 'conversation-draft-file',
    'draft-delete': 'conversation-draft-delete',
    'attachment-remove': 'session-document-delete',
  },
  'agent-ask': {
    ask: 'agent-ask-create',
    cancel: 'agent-ask-cancel',
  },
  'feedback-get': {
    mine: 'feedback-report-list',
    office: 'feedback-office-report-list',
    thread: 'feedback-thread-get',
  },
  'feedback-change': {
    report: 'feedback-report-submit',
    reply: 'feedback-thread-reply',
  },
  'proposal-get': {
    list: 'proposal-list',
    one: 'proposal-get',
  },
  'proposal-change': {
    create: 'proposal-create',
    apply: 'proposal-apply',
    dismiss: 'proposal-dismiss',
    'undo-change': 'agent-change-undo',
  },
  'people-list': {
    'project-members': 'project-member-list',
    'folder-access': 'project-folder-access-get',
    shares: 'sharing-get',
    'share-candidates': 'sharing-candidate-list',
    assignees: 'assignment-list',
    'assignee-candidates': 'assignment-candidate-list',
    'mention-candidates': 'conversation-mention-candidate-list',
    organization: 'organization-member-list',
    roles: 'organization-role-list',
    reviewers: 'document-version-reviewer-list',
    'review-guests': 'review-guest-link-list',
  },
  'assignment-change': {
    add: 'assignment-add',
    remove: 'assignment-remove',
  },
  'inbox-get': {
    list: 'inbox-list',
    summary: 'inbox-summary-get',
  },
  'inbox-change': {
    archive: 'inbox-item-archive',
    restore: 'inbox-item-restore',
    'archive-all': 'inbox-archive-all',
    'restore-all': 'inbox-restore-all',
    'mark-read': 'inbox-item-mark-read',
    'mark-unread': 'inbox-item-mark-unread',
  },
  'memory-get': {
    project: 'project-memory-list',
    personal: 'personal-memory-list',
    organization: 'organization-memory-list',
  },
  'memory-change': {
    create: 'memory-note-create',
    'project-create': 'project-memory-create',
    'project-update': 'project-memory-update',
    'project-delete': 'project-memory-delete',
    'project-topic-rename': 'project-memory-topic-rename',
    'organization-create': 'organization-memory-create',
    'organization-update': 'organization-memory-update',
    'organization-delete': 'organization-memory-delete',
    'extract-experience': 'project-experience-extract',
  },
  'personal-memory-change': {
    create: 'personal-memory-create',
    update: 'personal-memory-update',
    delete: 'personal-memory-delete',
    forget: 'personal-memory-forget',
    'topic-rename': 'personal-memory-topic-rename',
    'topic-delete': 'personal-memory-topic-delete',
    clear: 'personal-memory-clear',
  },
  'task-get': {
    list: 'task-list',
    one: 'task-get',
    runs: 'project-task-run-list',
    run: 'task-run-get',
  },
  'task-change': {
    delegate: 'task-delegate',
    create: 'task-create',
    update: 'task-update',
    delete: 'task-delete',
    run: 'task-run-start',
    'run-cancel': 'task-run-cancel',
    'run-add-document': 'task-run-document-add',
    'run-write-now': 'task-run-write-now',
    'run-review': 'task-run-review',
  },
  'skill-get': {
    list: 'skill-list',
    invocable: 'skill-invocable-list',
    search: 'skill-search',
    one: 'skill-get',
    categories: 'skill-category-list',
    review: 'skill-review',
  },
  'skill-change': {
    create: 'skill-create',
    update: 'skill-update',
    delete: 'skill-delete',
    'category-create': 'skill-category-create',
    'category-update': 'skill-category-update',
    'category-delete': 'skill-category-delete',
    'curated-enable': 'skill-curated-set-enabled',
  },
  'bim-model-get': {
    list: 'bim-model-list',
    one: 'bim-model-get',
    source: 'bim-model-source-get',
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, string | ShelfRouteNames>>>>

const OF_ROUTE = new Map<string, VariantOfRoute>()
const ROUTES_OF = new Map<string, string[]>()

for (const [operation, variants] of Object.entries(MERGED_ROUTES)) {
  const routes: string[] = []
  for (const [variant, names] of Object.entries(variants as Readonly<Record<string, string | ShelfRouteNames>>)) {
    const entries: [string, VariantOfRoute][] =
      typeof names === 'string'
        ? [[names, { operation, variant }]]
        : [
            [names.project, { operation, variant, shelf: 'project' }],
            [names.office, { operation, variant, shelf: 'office' }],
          ]
    for (const [route, of] of entries) {
      if (OF_ROUTE.has(route)) throw new Error(`${route} is a variant of two operations`)
      OF_ROUTE.set(route, of)
      routes.push(route)
    }
  }
  ROUTES_OF.set(operation, routes)
}

export function variantOfRoute(name: string): VariantOfRoute | undefined {
  return OF_ROUTE.get(name)
}

export function variantKeyOfRoute(name: string): string | undefined {
  const of = OF_ROUTE.get(name)
  return of && variantKey(of.operation, of.variant)
}

export function routeNamesOf(merged: string): readonly string[] | undefined {
  return ROUTES_OF.get(merged)
}

export function isVariantRoute(name: string): boolean {
  return OF_ROUTE.has(name)
}

const ROUTE_NAMES: Readonly<Record<string, Readonly<Record<string, string | ShelfRouteNames>>>> = MERGED_ROUTES

export function routeNamesOfRow(row: string): readonly string[] {
  const [operation = '', variant] = row.split('#')
  const names = variant === undefined ? undefined : ROUTE_NAMES[operation]?.[variant]
  if (names === undefined) return [row]
  return typeof names === 'string' ? [names] : [names.project, names.office]
}
