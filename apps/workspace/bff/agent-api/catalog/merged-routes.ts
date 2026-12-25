import { type VariantOfRoute, variantKey } from '../variants'
import { MODEL_ROUTES } from './model-routes'
import { PREFERENCE_ROUTES } from './preference-routes'
import { SENSITIVE_ROUTES } from './sensitive-routes'
import { TASK_ROUTES } from './task-routes'

type ShelfRouteNames = { readonly project: string; readonly office: string; readonly personal?: string }

export const MERGED_ROUTES = {
  'folder-list': {
    folders: { project: 'project-folder-list', office: 'office-shelf-folder-list', personal: 'personal-shelf-folder-list' },
    bin: { project: 'project-folder-bin-list', office: 'office-shelf-folder-bin-list', personal: 'personal-shelf-folder-bin-list' },
  },
  'folder-change': {
    create: { project: 'project-folder-create', office: 'office-shelf-folder-create', personal: 'personal-shelf-folder-create' },
    ensure: { project: 'project-folder-ensure', office: 'office-shelf-folder-ensure', personal: 'personal-shelf-folder-ensure' },
    update: { project: 'project-folder-update', office: 'office-shelf-folder-update', personal: 'personal-shelf-folder-update' },
    bin: { project: 'project-folder-delete', office: 'office-shelf-folder-delete', personal: 'personal-shelf-folder-delete' },
    restore: { project: 'project-folder-restore', office: 'office-shelf-folder-restore', personal: 'personal-shelf-folder-restore' },
    purge: { project: 'project-folder-bin-purge', office: 'office-shelf-folder-bin-purge', personal: 'personal-shelf-folder-bin-purge' },
  },
  'document-list': {
    documents: 'document-list',
    summary: 'document-summary-get',
    sheets: 'project-sheet-list',
    uploads: 'project-upload-list',
    'upload-batch': 'upload-batch-get',
    arriving: 'upload-arriving-get',
    quarantine: 'quarantine-list',
    deletions: 'deletion-list',
  },
  'document-get': {
    row: 'document-get',
    status: 'document-status',
    download: 'document-download',
    preview: 'document-preview-get',
    file: 'document-file-get',
    'page-picture': 'document-page-picture-get',
    'page-rendition': 'wiki-rendition-get',
    thumbnail: 'document-thumbnail-get',
    quarantine: 'document-quarantine-get',
    'run-file': 'run-file-rendition-get',
  },
  'document-read': {
    text: 'document-text-get',
    page: 'wiki-read',
    'page-sources': 'wiki-sources-get',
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
    quotes: 'passage-check',
    suggest: 'workspace-search-suggest',
    export: 'workspace-search-export',
  },
  'document-upload': {
    file: 'document-upload',
    page: 'wiki-add',
    'page-copy': 'wiki-duplicate',
    conversation: 'session-document-upload',
    revision: 'document-revision-upload',
    draft: 'document-version-file-replace',
    diagram: 'diagram-file',
    'base-knowledge': 'base-knowledge-upload',
    edition: 'base-knowledge-edition-add',
    link: 'document-upload-link',
  },
  'document-upload-batch': {
    open: 'upload-batch-open',
    seal: 'upload-batch-seal',
  },
  'document-update': {
    rename: 'document-rename',
    move: 'document-move',
    'arrange-page': 'wiki-arrange',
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
    'edit-page': 'wiki-edit',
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
    'compare-again': 'revision-compare-again',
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
    'project-one': 'project-issue-get',
    'project-chat': 'project-issue-chat-list',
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
    'project-update': 'project-issue-update',
  },
  'issue-import': {
    list: 'annotation-batch-create',
    bcf: 'model-marks-bcf-import',
    answer: 'answer-annotation-create',
    'answer-to-project': 'project-issue-create',
  },
  'issue-comment-change': {
    add: 'annotation-reply-create',
    reword: 'annotation-reply-update',
    'take-back': 'annotation-reply-delete',
    'photo-add': 'annotation-photo-upload',
    'photo-remove': 'annotation-photo-delete',
    'project-add': 'project-issue-reply-create',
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
  ...MODEL_ROUTES,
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
    'reading-propose': 'project-intake-reading-propose',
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
    invitations: 'organization-invitation-list',
    roles: 'organization-role-list',
    reviewers: 'document-version-reviewer-list',
    'review-guests': 'review-guest-link-list',
    'issue-assignees': 'project-issue-assignee-list',
  },
  'assignment-change': {
    add: 'assignment-add',
    remove: 'assignment-remove',
    remind: 'inbox-waiting-on-remind',
  },
  'inbox-get': {
    list: 'inbox-list',
    summary: 'inbox-summary-get',
    'waiting-on': 'inbox-waiting-on-get',
  },
  'inbox-change': {
    archive: 'inbox-item-archive',
    restore: 'inbox-item-restore',
    snooze: 'inbox-item-snooze',
    unsnooze: 'inbox-item-unsnooze',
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
    'project-update': 'project-memory-update',
    'project-delete': 'project-memory-delete',
    'project-topic-rename': 'project-memory-topic-rename',
    'organization-update': 'organization-memory-update',
    'organization-delete': 'organization-memory-delete',
    'extract-experience': 'project-experience-extract',
  },
  'personal-memory-change': {
    update: 'personal-memory-update',
    delete: 'personal-memory-delete',
    forget: 'personal-memory-forget',
    'topic-rename': 'personal-memory-topic-rename',
    'topic-delete': 'personal-memory-topic-delete',
    clear: 'personal-memory-clear',
  },
  ...TASK_ROUTES,
  'bim-model-get': {
    list: 'bim-model-list',
    one: 'bim-model-get',
    source: 'bim-model-source-get',
    shape: 'bim-model-shape-get',
  },
  'mail-get': {
    address: 'inbound-mail-address-get',
    held: 'inbound-mail-list',
    'held-one': 'inbound-mail-get',
    'held-text': 'inbound-mail-text-get',
    'held-part': 'inbound-mail-part-content-get',
    'held-original': 'inbound-mail-original-get',
    threads: 'mail-thread-list',
    thread: 'mail-thread-get',
    'thread-original': 'mail-thread-entry-original-get',
    imports: 'mail-import-list',
    import: 'mail-import-get',
  },
  'inbound-mail-change': {
    file: 'inbound-mail-file',
    dismiss: 'inbound-mail-dismiss',
    restore: 'inbound-mail-restore',
    report: 'inbound-mail-report',
    'address-create': 'inbound-mail-address-create',
    'address-forwards': 'inbound-mail-address-forwards-set',
    'address-rotate': 'inbound-mail-address-rotate',
    'address-delete': 'inbound-mail-address-delete',
  },
  'mail-thread-change': {
    detach: 'mail-thread-entry-detach',
    unfollow: 'mail-thread-unfollow',
    'import-start': 'mail-import-start',
    'import-part': 'mail-import-part-upload',
    'import-complete': 'mail-import-complete',
    'import-cancel': 'mail-import-cancel',
  },
  'knowledge-get': {
    corpus: 'knowledge-base-get',
    'corpus-document': 'knowledge-document-get',
    coverage: 'coverage-get',
    'norm-register': 'norm-list',
    'edition-as-of': 'base-knowledge-edition-as-of',
    works: 'base-knowledge-work-list',
    'citation-style': 'citation-style-get',
    'citation-format': 'citation-format',
    site: 'site-resolve',
    address: 'address-search',
  },
  'base-knowledge-get': {
    list: 'base-knowledge-list',
    one: 'base-knowledge-get',
    folders: 'base-knowledge-folder-list',
    'project-norms': 'project-norm-list',
    'folder-norms': 'office-shelf-folder-norms-list',
  },
  'base-knowledge-change': {
    propose: 'base-knowledge-propose',
    update: 'base-knowledge-update',
    check: 'base-knowledge-check-record',
    unlist: 'base-knowledge-unlist',
    remove: 'base-knowledge-remove',
    bulk: 'base-knowledge-bulk',
    'folder-create': 'base-knowledge-folder-create',
  },
  'base-knowledge-decide': {
    confirm: 'base-knowledge-confirm',
    licence: 'base-knowledge-licence-set',
    report: 'base-knowledge-report',
  },
  'norm-sort': {
    recognize: 'base-knowledge-recognize',
    settle: 'base-knowledge-settle',
    'place-project': 'project-norm-place',
    'decide-folder': 'office-shelf-folder-norms-decide',
  },
  'organization-get': {
    countries: 'organization-countries-get',
    storage: 'organization-storage-get',
    'download-log': 'organization-download-log-list',
    conventions: 'office-conventions-list',
    holds: 'hold-list',
    computers: 'organization-computers-get',
    'model-copies': 'organization-model-copies-get',
    'cad-updates': 'organization-cad-updates-get',
    'cad-reports': 'organization-cad-reports-get',
    usage: 'organization-usage-get',
    'usage-notice': 'organization-usage-notice-get',
    budgets: 'organization-budget-get',
  },
  'organization-settings-get': {
    settings: 'organization-settings-get',
    instructions: 'organization-instructions-get',
    'model-config': 'organization-model-config-get',
    'model-config-versions': 'organization-model-config-version-list',
    models: 'organization-model-search',
    'upload-screening': 'organization-upload-screening-get',
    'project-upload-screening': 'project-upload-screening-get',
    'confidential-release': 'organization-confidential-release-get',
    'member-connectors': 'organization-member-connectors-get',
    'deleted-folder-content': 'organization-deleted-folder-content-get',
    'model-sharing': 'organization-model-sharing-get',
    'widget-token': 'widget-token-get',
  },
  'organization-change': {
    'conventions-decide': 'office-conventions-decide',
    'hold-place': 'hold-create',
    'budget-set': 'organization-budget-set',
    'budget-remove': 'organization-budget-remove',
    settings: 'organization-settings-update',
    instructions: 'organization-instructions-set',
    'model-config': 'organization-model-config-set',
    'model-config-activate': 'organization-model-config-version-activate',
    'computer-end': 'organization-computer-end',
    'cad-updates': 'organization-cad-updates-set',
    'cad-reports': 'organization-cad-reports-set',
  },
  'design-system-get': {
    resolved: 'design-system-resolve',
    list: 'design-system-list',
    one: 'design-system-get',
    check: 'design-system-check',
    preview: 'design-system-preview',
    'draft-preview': 'design-system-draft-preview',
    import: 'design-system-import',
  },
  'design-system-change': {
    create: 'design-system-create',
    update: 'design-system-update',
    'file-put': 'design-system-file-put',
    'file-delete': 'design-system-file-delete',
    delete: 'design-system-delete',
    'use-for-project': 'project-design-system-set',
  },
  'platform-cad-release': {
    get: 'platform-cad-releases-get',
    rollout: 'platform-cad-release-rollout-set',
    withdraw: 'platform-cad-release-withdraw',
  },
  ...PREFERENCE_ROUTES,
  ...SENSITIVE_ROUTES,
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
            ...(names.personal ? [[names.personal, { operation, variant, shelf: 'personal' }] as [string, VariantOfRoute]] : []),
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

const KEY_OF_ROUTE: ReadonlyMap<string, string> = new Map([...OF_ROUTE].map(([route, of]) => [route, variantKey(of.operation, of.variant)]))

export function variantKeyOfRoute(name: string): string | undefined {
  return KEY_OF_ROUTE.get(name)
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
