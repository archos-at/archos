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
  'document-list': {
    documents: 'document-list',
    summary: 'document-summary-get',
    sheets: 'project-sheet-list',
    uploads: 'project-upload-list',
    'upload-batch': 'upload-batch-get',
    quarantine: 'quarantine-list',
    deletions: 'deletion-list',
  },
  'document-get': {
    row: 'document-get',
    status: 'document-status',
    download: 'document-download',
    preview: 'document-preview-get',
    file: 'document-file-get',
    thumbnail: 'document-thumbnail-get',
    quarantine: 'document-quarantine-get',
  },
  'document-read': {
    text: 'document-text-get',
    visual: 'document-visual-details-get',
    model: 'document-model-get',
    rooms: 'document-rooms-list',
    'rooms-export': 'document-rooms-export',
    calibrations: 'drawing-calibration-list',
    measure: 'document-measure',
  },
  'document-find': {
    name: 'document-by-name-resolve',
    'name-match': 'document-name-match',
    'revision-candidates': 'document-revision-candidates',
    'similar-passage': 'passage-similar-search',
    suggest: 'workspace-search-suggest',
    export: 'workspace-search-export',
  },
  'document-upload': {
    file: 'document-upload',
    conversation: 'session-document-upload',
    revision: 'document-revision-upload',
    diagram: 'diagram-file',
    'base-knowledge': 'base-knowledge-upload',
    edition: 'base-knowledge-edition-add',
  },
  'document-upload-batch': {
    open: 'upload-batch-open',
    seal: 'upload-batch-seal',
  },
  'document-update': {
    rename: 'document-rename',
    move: 'document-move',
    tags: 'document-tags-update',
    archive: 'document-archive',
    unarchive: 'document-unarchive',
    bin: 'document-bin',
    restore: 'document-restore',
    'delete-permanently': 'document-delete',
    role: 'document-role-declare',
    'role-clear': 'document-role-clear',
    'request-allow': 'document-quarantine-allow-request',
    cleanup: 'project-cleanup-confirm',
  },
  'document-reingest': {
    reingest: 'document-reingest',
    cancel: 'document-ingest-cancel',
    'reindex-project': 'project-reindex',
    'reingest-failed': 'organization-failed-document-reingest',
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
    publish: 'document-version-publish',
    discard: 'document-version-discard',
  },
  'document-version-decide': {
    approve: 'document-version-approve',
    reject: 'document-version-reject',
    'request-changes': 'document-version-request-changes',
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
    recheck: 'annotation-recheck',
    'site-photo-check': 'site-photo-check-get',
    'answer-draft': 'answer-annotation-draft',
    'unread-anchors': 'inbox-unread-anchor-list',
  },
  'issue-file-get': {
    photo: 'annotation-photo-get',
    viewpoint: 'annotation-viewpoint-get',
    'viewpoint-snapshot': 'annotation-viewpoint-snapshot-get',
    export: 'document-annotations-export',
    'project-export': 'project-annotations-export',
    bcf: 'model-marks-bcf-export',
  },
  'issue-change': {
    update: 'annotation-update',
    delete: 'annotation-delete',
    'set-aside': 'annotation-set-aside',
    'set-aside-undo': 'annotation-set-aside-undo',
    remind: 'annotation-remind',
    'send-done': 'annotation-send-done',
    'site-photo-check': 'site-photo-check',
    'site-photo-decide': 'site-photo-proposal-decide',
  },
  'issue-import': {
    list: 'annotation-batch-create',
    bcf: 'model-marks-bcf-import',
    answer: 'answer-annotation-create',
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
  },
  'review-change': {
    start: 'drawing-review-start',
    change: 'drawing-review-change',
    respond: 'drawing-review-respond',
    'meeting-start': 'review-meeting-start',
    'meeting-change': 'review-meeting-change',
    'meeting-record': 'review-meeting-record',
    'minutes-save': 'review-minutes-save',
  },
  'bim-check-get': {
    list: 'bim-check-list',
    export: 'bim-checks-export',
  },
  'bim-check-change': {
    confirm: 'bim-check-confirm',
    withdraw: 'bim-check-withdraw',
  },
  'drawing-change': {
    'rooms-read': 'document-rooms-read',
    'rooms-keep': 'document-rooms-keep',
    'room-correct': 'document-room-update',
    'room-revert': 'document-room-correction-revert',
  },
  'drawing-calibration-change': {
    set: 'drawing-calibration-set',
    withdraw: 'drawing-calibration-withdraw',
  },
  'project-list': {
    projects: 'project-list',
    'same-address': 'project-same-address-list',
    'other-projects': 'cross-project-projects',
  },
  'project-get': {
    row: 'project-get',
    overview: 'project-overview-get',
    profile: 'project-profile-get',
    record: 'project-record-get',
    intake: 'project-intake-get',
    'intake-definition': 'project-intake-definition-get',
    'intake-needs': 'project-intake-reading-needs',
    base: 'project-base-get',
    findings: 'project-document-findings',
    'document-roles': 'document-role-list',
    brief: 'cross-project-brief',
  },
  'project-update': {
    name: 'project-rename',
    status: 'project-status-set',
    'start-month': 'project-period-set',
    site: 'project-site-set',
    'profile-patch': 'project-profile-patch',
    summary: 'project-summary-generate',
    'person-add': 'project-person-add',
    'person-change': 'project-person-update',
    'person-erase': 'project-person-delete',
    'base-confirm': 'project-base-confirm',
    delete: 'project-delete',
    restore: 'project-restore',
  },
  'project-check': {
    classification: 'classification-evaluate',
    consistency: 'project-consistency-check',
    cleanup: 'project-cleanup-propose',
  },
  'project-intake-change': {
    start: 'project-intake-start',
    decide: 'project-intake-decide',
    building: 'project-intake-building',
    complete: 'project-intake-complete',
    'reading-record': 'project-intake-reading-record',
    'reading-withdraw': 'project-intake-reading-withdraw',
  },
  'file-run-start': {
    move: 'document-move-run-start',
    copy: 'document-copy-run-start',
    bin: 'document-bin-run-start',
    'bin-entries': 'bin-entry-run-start',
    'root-sort': { project: 'project-root-sort-start', office: 'office-shelf-root-sort-start' },
  },
  'file-run-get': {
    move: 'document-move-run-get',
    copy: 'document-copy-run-get',
    bin: 'document-bin-run-get',
    'bin-entries': 'bin-entry-run-get',
    'root-sort': 'root-sort-run-get',
    'shelf-root': { project: 'project-root-sort-get', office: 'office-shelf-root-sort-get' },
    'bin-terms': 'document-bin-terms-get',
  },
  'file-run-change': {
    'resolve-move': 'document-move-run-resolve',
    'undo-move': 'document-move-run-undo',
    'resolve-copy': 'document-copy-run-resolve',
    'undo-copy': 'document-copy-run-undo',
    'undo-bin': 'document-bin-run-restore',
    'apply-root-sort': 'root-sort-run-apply',
    'cancel-root-sort': 'root-sort-run-cancel',
    'undo-root-sort': 'root-sort-run-undo',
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
const ROUTES_OF_KEY = new Map<string, string[]>()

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
    ROUTES_OF_KEY.set(variantKey(operation, variant), entries.map(([route]) => route))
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

export function routeNamesOfRow(row: string): readonly string[] {
  return ROUTES_OF_KEY.get(row) ?? [row]
}
