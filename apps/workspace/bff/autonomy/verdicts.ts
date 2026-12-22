import type { AskKind } from './wire'

/** Why each operation the agent may propose asks in every mode. One that can show from its facts that a call is safe has `standsAlone` instead. */
export const ALWAYS_ASKS: Readonly<Record<AskKind, readonly string[]>> = {
  deletes_for_good: [
    'annotation-photo-delete', 'annotation-reply-delete', 'base-knowledge-bulk', 'base-knowledge-remove', 'cad-copies-delete', 'conversation-delete',
    'conversation-delete-all', 'conversation-draft-delete', 'design-system-delete', 'design-system-file-delete', 'document-delete', 'inbound-mail-address-delete',
    'inbound-mail-address-rotate', 'mail-import-cancel', 'mail-thread-entry-detach', 'office-shelf-folder-bin-purge', 'organization-memory-delete',
    'personal-memory-clear', 'personal-memory-delete', 'personal-memory-topic-delete', 'personal-shelf-folder-bin-purge', 'project-cleanup-confirm',
    'project-folder-bin-purge', 'project-memory-delete', 'saved-search-delete', 'session-document-delete', 'skill-category-delete', 'skill-delete', 'task-delete',
    'task-template-delete',
  ],
  puts_away: [
    'annotation-set-aside', 'bin-entry-run-start', 'cad-unlink', 'document-archive', 'document-bin', 'document-bin-run-start', 'document-ingest-cancel',
    'document-role-clear', 'inbound-mail-dismiss', 'office-shelf-folder-delete', 'personal-shelf-folder-delete', 'project-delete', 'project-folder-delete',
    'root-sort-run-cancel', 'task-run-cancel',
  ],
  sends_out: ['answer-feedback-submit', 'base-knowledge-report', 'feedback-report-submit', 'feedback-thread-reply'],
  tells_others: [
    'annotation-photo-upload', 'annotation-remind', 'annotation-reply-update', 'annotation-send-done', 'answer-annotation-create', 'assignment-add', 'assignment-remove',
    'conversation-message-add', 'conversation-message-update', 'document-quarantine-allow-request', 'document-revision-upload', 'document-version-submit',
    'inbound-mail-file', 'mail-thread-unfollow', 'project-issue-create', 'project-issue-reply-create', 'project-issue-update', 'review-meeting-change',
    'review-meeting-record', 'review-meeting-start', 'review-minutes-save',
  ],
  changes_access: [
    'cad-link', 'cad-sharing', 'inbound-mail-address-create', 'inbound-mail-address-forwards-set',
    'mention-request-release', 'organization-computer-end', 'project-person-add', 'project-person-delete', 'project-person-update', 'saved-search-update',
  ],
  changes_for_office: [
    'base-knowledge-check-record', 'base-knowledge-edition-add', 'base-knowledge-folder-create', 'base-knowledge-propose', 'base-knowledge-recognize',
    'base-knowledge-unlist', 'base-knowledge-update', 'base-knowledge-upload', 'design-system-create', 'design-system-file-put', 'design-system-update',
    'office-conventions-decide', 'office-shelf-folder-create', 'office-shelf-folder-ensure', 'office-shelf-folder-norms-decide', 'office-shelf-folder-update', 'organization-failed-document-reingest',
    'organization-memory-update', 'project-create', 'project-design-system-set', 'skill-category-create', 'skill-category-update', 'skill-create', 'skill-update',
    'task-template-save', 'task-template-update',
  ],
  decides_in_your_name: [
    'base-knowledge-confirm', 'base-knowledge-licence-set', 'base-knowledge-settle', 'bim-check-confirm', 'bim-check-withdraw', 'document-revision-link-set',
    'document-revision-question-answer', 'document-role-declare', 'document-version-approve', 'document-version-publish', 'document-version-reject',
    'document-version-request-changes', 'drawing-calibration-set', 'drawing-calibration-withdraw', 'hold-create', 'project-base-confirm', 'project-intake-building',
    'project-intake-complete', 'project-intake-decide', 'project-norm-place', 'project-period-set', 'project-site-set', 'project-status-set', 'site-photo-check',
    'site-photo-proposal-decide', 'task-run-review',
  ],
  starts_work: [
    'document-copy-run-resolve', 'document-copy-run-start', 'document-move-run-resolve', 'document-move-run-start', 'document-reingest', 'document-rooms-read',
    'drawing-review-change', 'drawing-review-start', 'mail-import-complete', 'mail-import-start', 'office-shelf-root-sort-start', 'project-experience-extract',
    'project-intake-start', 'project-reindex', 'project-root-sort-start', 'project-summary-generate', 'revision-compare-again', 'root-sort-run-apply',
    'task-run-start', 'task-run-write-now', 'upload-batch-open', 'upload-batch-seal',
  ],
  adds_content: [
    'cad-publish', 'conversation-create', 'diagram-file', 'document-thread-ensure', 'document-upload', 'mail-import-part-upload', 'model-marks-bcf-import',
    'personal-shelf-folder-ensure', 'project-folder-ensure', 'session-document-upload', 'task-run-document-add',
  ],
  rewrites_content: [
    'conversation-update', 'document-room-update', 'document-rooms-keep', 'document-tags-update', 'document-version-file-replace', 'document-version-restore', 'personal-memory-topic-rename',
    'personal-memory-update', 'personal-shelf-folder-update', 'project-folder-update', 'project-memory-topic-rename', 'project-memory-update', 'project-profile-patch',
    'project-profile-replace', 'project-rename', 'revision-change-align', 'revision-change-note', 'task-update',
  ],
  takes_back: [
    'annotation-set-aside-undo', 'answer-feedback-retract', 'cad-change-revert', 'document-bin-run-restore', 'document-copy-run-undo', 'document-move-run-undo',
    'document-restore', 'document-room-correction-revert', 'document-unarchive', 'inbound-mail-restore', 'office-shelf-folder-restore', 'personal-shelf-folder-restore',
    'project-folder-restore', 'project-restore', 'root-sort-run-undo',
  ],
}

const KIND_OF = new Map(Object.entries(ALWAYS_ASKS).flatMap(([kind, names]) => names.map((name) => [name, kind as AskKind] as const)))

/** An operation nobody gave a verdict asks as well: it is somebody's work until shown otherwise. */
export const askKindOf = (operation: string): AskKind => KIND_OF.get(operation) ?? 'decides_in_your_name'
