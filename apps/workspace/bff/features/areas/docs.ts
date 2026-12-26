import type { Feature } from '../feature'

export const DOCS = {
  'docs.project_files': {
    uses: [{ event: 'document_uploaded', where: { source: ['web'], shelf: ['project', null] } }],
    visits: ['/app/projects/[id]/files', '/app/projects/[id]/settings/documents', '/app/uploads/[id]'],
    clicks: [
      'files-select', 'files-sort-key', 'files-selection-delete', 'files-selection-copy', 'files-duplicate', 'files-copy-to',
      'files-copy-shelf', 'files-picker-new-folder', 'files-picker-new-folder-create', 'files-add', 'files-new-folder',
      'folder-upload-confirm', 'files-tree-column', 'files-tree-open', 'files-tree-expand', 'files-toggle-expanded', 'uploads-cancel-all',
      'uploads-retry-all', 'uploads-dismiss-all', 'uploads-row-retry', 'uploads-row-stop', 'uploads-row-cancel', 'uploads-row-dismiss',
      'uploads-row-open',
    ],
    agentTools: ['list_files', 'read_file', 'grep', 'glob', 'ls', 'read_document', 'look'],
  },
  'docs.pages': {
    clicks: [
      'answer-link-open', 'files-new-page', 'files-upload-import-pages', 'files-empty-new-page', 'listing-new-page', 'folder-new-page',
      'palette-new-page', 'answer-page-add', 'answer-page-card-all', 'answer-page-card-list-open', 'answer-page-card-open',
      'answer-page-card-retry', 'answer-page-more', 'answer-page-open', 'answer-page-save', 'page-agent-changes', 'page-agent-edit',
      'page-agent-undo', 'page-annotate', 'page-ask', 'page-awaited-choose', 'page-backlink-open', 'page-block-add', 'page-block-around',
      'page-block-menu', 'page-callout-tone', 'page-card-open', 'page-child-create', 'page-citation', 'page-citation-edit',
      'page-citation-guideline', 'page-citation-remove', 'page-citation-save', 'page-citation-source', 'page-code-language',
      'page-code-language-pick', 'page-contents-jump', 'page-file-open', 'page-formula-edit', 'page-icon-add', 'page-icon-change',
      'page-icon-pick', 'page-icon-remove', 'page-import-as-files', 'page-import-cancel', 'page-import-choose', 'page-import-open',
      'page-import-release', 'page-import-release-all', 'page-import-start', 'page-import-stop', 'page-in-bin-restore', 'page-link',
      'page-link-address', 'page-link-open', 'page-link-copy', 'page-link-edit', 'page-link-open', 'page-link-page', 'page-link-remove',
      'page-mention', 'page-menu-choose', 'page-open-points-all', 'page-parent-open', 'page-path-parent', 'page-picker-page',
      'page-retry', 'page-sibling-open', 'page-siblings', 'page-source-close', 'page-source-edit', 'page-source-number',
      'page-source-open', 'page-source-whole', 'page-start-decision', 'page-start-meeting', 'page-start-overview', 'page-start-visit',
      'page-table-align', 'page-table-change', 'page-table-menu', 'page-table-resize', 'page-toggle', 'page-turn-into', 'page-undo',
      'page-redo', 'page-indent', 'page-outdent',
    ],
    agentTools: ['ops__wiki_add', 'ops__wiki_edit', 'ops__wiki_read'],
  },
  'docs.office_shelf': {
    uses: [{ event: 'document_uploaded', where: { source: ['web'], shelf: ['office_shelf'] } }],
    visits: ['/app/office-shelf'],
  },
  'docs.personal_shelf': {
    uses: [{ event: 'document_uploaded', where: { source: ['web'], shelf: ['personal_shelf'] } }],
    visits: ['/app/personal-shelf'],
  },
  'docs.preview': {
    uses: ['document_opened', { event: 'document_downloaded', where: { access: ['open'] } }],
    clicks: [
      'project-start-documents-open', 'document-view-back', 'document-view-ask', 'document-view-details-toggle', 'document-view-expand',
      'document-view-status-details', 'document-download', 'document-read-again',
    ],
  },
  'docs.ask_on_plan': {
    uses: [{ event: 'document_frame_drawn', where: { outcome: ['asked'] } }],
    clicks: ['plan-frame-ask', 'plan-tool-ask', 'composer-frame-clear', 'answer-place-letter', 'plan-answer-letter'],
  },
  'docs.annotations': {
    uses: [
      'annotation_created', 'annotation_closed', 'project_issue_created', 'project_issue_closed', 'project_issue_replied',
      'annotation_reopened', 'annotation_carried', 'annotation_carry_undone',
      { event: 'report_exported', where: { kind: ['annotations', 'open_points'] } },
    ],
    visits: ['/app/projects/[id]/open-points'],
    clicks: [
      'project-start-points-open', 'files-open-points', 'inline-annotate', 'agent-mark-show', 'plan-frame-annotate', 'answer-as-annotation',
      'answer-excerpt-hand-over', 'hand-over-submit', 'hand-over-cancel', 'hand-over-again', 'handed-point-open', 'issue-assignee',
      'open-points-issue-open', 'issue-open-chat', 'issue-resolve', 'issue-dismiss', 'issue-reopen', 'review-tool-annotate',
      'review-tool-chat', 'review-card-close', 'review-with-agent', 'review-row-remind', 'review-note-all', 'review-note-group',
      'review-note-all-confirm', 'review-send-done', 'review-response-choice', 'review-response-submit', 'review-response-row',
      'review-start-meeting', 'review-create-minutes', 'review-open-minutes', 'document-view-invite', 'document-view-meeting',
      'document-view-minutes', 'review-photo-add', 'review-photo-take', 'review-photo-retry', 'review-photo-open', 'review-photo-remove',
      'review-photo-previous', 'review-photo-next',
    ],
    agentTools: ['annotation_create', 'annotation_list', 'canvas__mark', 'canvas__marks', 'ops__annotation_create'],
    operations: ['annotation-create', 'annotation-batch-create', 'project-issue-create'],
  },
  'docs.decisions': {
    flags: ['decision-log'],
    uses: ['project_decision_recorded', 'project_decision_answered'],
    visits: ['/app/projects/[id]/files/decisions/[[...place]]'],
    clicks: [
      'decision-after-done', 'decision-after-end', 'decision-after-instead', 'decision-answer-go-on', 'decision-answer-later',
      'decision-answer-no', 'decision-answer-outdated', 'decision-answer-over', 'decision-answer-replace', 'decision-answer-still-holds',
      'decision-answer-unsure', 'decision-answer-wrong', 'decision-answer-yes', 'decision-attach-document', 'decision-attach-upload',
      'decision-attached-open', 'decision-attached-today', 'decision-changing-anew', 'decision-changing-over', 'decision-changing-right',
      'decision-changing-say-over', 'decision-folder-leave', 'decision-folder-menu', 'decision-folder-open', 'decision-folder-rename',
      'decision-history-retry', 'decision-menu', 'decision-menu-answer', 'decision-menu-answerAfterAll', 'decision-menu-change',
      'decision-menu-takeBack', 'decision-menu-withdraw', 'decision-more', 'decision-new', 'decision-otherwise-save',
      'decision-page-askAgain', 'decision-page-attach', 'decision-page-change', 'decision-page-decide', 'decision-page-end',
      'decision-page-history', 'decision-page-holdsAgain', 'decision-page-instead', 'decision-page-link', 'decision-page-putRight',
      'decision-page-remind', 'decision-page-stillHolds', 'decision-page-take-off', 'decision-page-unsure', 'decision-page-withdraw',
      'decision-page-wrong', 'decision-page-yes', 'decision-read', 'decision-record-attach', 'decision-record-take-off',
      'decision-which-back', 'decision-which-both', 'decision-which-replaces', 'decisions-filter', 'decisions-filter-over',
      'decisions-filter-remove', 'decisions-filter-reset', 'decisions-filter-show', 'decisions-sent-back', 'decisions-waiting',
      'decisions-whole-project', 'open-points-undecided',
    ],
    operations: ['project-decision-record', 'project-decision-answer', 'project-decision-list', 'project-decision-get'],
  },
  'docs.review_meetings': {
    flags: ['review-meetings'],
    visits: ['/app/minutes/[documentId]'],
    clicks: [
      'meeting-step-previous', 'meeting-step-next', 'meeting-next-sheet', 'meeting-create-minutes', 'meeting-people-open',
      'meeting-person-present', 'meeting-end', 'meeting-record-assignee', 'meeting-record-assignee-pick', 'meeting-record-due',
      'meeting-record-close', 'meeting-record-submit', 'start-meeting-sheet', 'start-meeting-present', 'start-meeting-cancel',
      'start-meeting-submit', 'minutes-back', 'minutes-bcf-download', 'minutes-print', 'minutes-print-view', 'minutes-copy-office',
      'minutes-copy-external', 'minutes-contents-toggle', 'minutes-output-pick', 'minutes-distribution-person', 'minutes-send',
      'minutes-save',
    ],
  },
  'docs.measure': {
    flags: ['drawing-measure'],
    clicks: [
      'drawing-measure-open', 'measure-as-note', 'measure-discard', 'measure-finish-touch', 'review-count-area', 'review-count-whole',
      'review-count-cancel-area', 'review-count-keep', 'review-count-unsure-keep', 'review-count-unsure-remove', 'review-count-kind',
      'review-count-kinds-more', 'review-tool-measure', 'not-raised-earlier-show',
    ],
    agentTools: ['drawing_measure'],
  },
  'docs.measure_scale': {
    partOf: 'docs.measure',
    uses: ['drawing_calibration_set', 'drawing_calibration_withdrawn'],
    clicks: ['plan-room-check-scale'],
    operations: ['drawing-calibration-list', 'drawing-calibration-set', 'drawing-calibration-withdraw'],
  },
  'docs.measure_rooms': {
    partOf: 'docs.measure',
    uses: [
      'document_rooms_read', 'document_room_opened', 'document_room_corrected',
      { event: 'report_exported', where: { kind: ['room_list'] } },
    ],
    clicks: [
      'plan-room-corner', 'plan-room-undo', 'plan-room-how-measured', 'plan-room-all', 'rooms-details-toggle', 'rooms-details-retry',
      'rooms-table-row', 'rooms-table-export', 'rooms-table-more', 'drawing-room-open', 'review-detect-rooms', 'measure-detect-rooms',
      'detected-rooms-keep', 'detected-rooms-export', 'review-room-keep', 'review-room-ask', 'review-layer-rooms', 'review-more-rooms',
    ],
    operations: [
      'document-rooms-list', 'document-rooms-read', 'document-rooms-keep', 'document-rooms-export', 'document-room-update',
      'document-room-correction-revert',
    ],
  },
  'docs.versions': {
    uses: [
      'document_release_changed', 'revision_compared', 'document_revision_linked', 'revision_change_opened', 'revision_change_annotated',
    ],
    clicks: [
      'document-index-chip-changes', 'document-index-chip-newer', 'document-change-mark', 'document-change-row',
      'document-changes-row-open', 'document-change-resolve', 'document-change-ask', 'document-change-annotate',
      'document-change-align-open', 'document-change-compare-again', 'document-change-undo-carry', 'revision-link-question-yes',
      'revision-link-question-no', 'revision-compare-open', 'revision-compare-previous', 'revision-compare-mode-side',
      'revision-compare-mode-overlay', 'revision-compare-mode-swipe', 'revision-compare-changes-fold', 'revision-compare-changes-unfold',
      'revision-text-compare', 'document-lifecycle-submit', 'document-lifecycle-publish', 'document-review-approve-send',
      'review-revisions-open', 'review-revision-open', 'review-revision-back', 'review-revision-compare', 'review-revision-swipe',
      'review-compare-older', 'review-carried-toggle', 'review-carried-retry',
    ],
    operations: ['document-revision-compare'],
  },
  'docs.search': {
    uses: [
      'search_issued', 'search_result_opened', 'search_refined', 'saved_search_created', 'saved_search_run', 'search_suggestion_picked',
      { event: 'report_exported', where: { kind: ['plan_list'] } },
    ],
    visits: ['/app/search'],
    clicks: [
      'search-facet-toggle', 'search-filter-remove', 'search-facet-expand', 'search-clear-filters', 'saved-search-save',
      'filter-fact-add', 'files-search-within-folder', 'files-search-within-shelf', 'files-show-in-folder', 'files-search-clear',
    ],
    agentTools: ['knowledge_search'],
  },
  'docs.filing': {
    uses: [{ event: 'proposal_decided', where: { kind: ['file_operation'] } }],
    agentTools: ['write_file', 'edit_file'],
  },
  'docs.bin': {
    visits: ['/app/projects/[id]/files/bin'],
    clicks: [
      'bin-open', 'bin-folder-purge', 'bin-folder-restore', 'project-bin-restore', 'bin-purge-confirm', 'bin-entry-select',
      'bin-entries-select-all', 'bin-entries-restore', 'bin-entries-empty',
    ],
  },
  'docs.download': {
    uses: [{ event: 'document_downloaded', where: { access: ['download'] } }],
    clicks: ['document-download', 'document-download-pdf', 'document-version-download', 'document-zip-download', 'folder-zip-download'],
  },
  'docs.agent_authored': {
    flags: ['agent-authored-documents'],
    uses: [{ event: 'document_uploaded', where: { source: ['agent'] } }],
    agentTools: ['conversation_draft_file', 'ops__conversation_draft_file'],
    operations: ['conversation-draft-file'],
  },
} as const satisfies Record<`docs.${string}`, Feature>
