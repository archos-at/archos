import type { Feature } from '../feature'

export const MODEL = {
  'model.viewer': {
    flags: ['ifc-models'],
    uses: ['ifc_model_opened'],
    visits: ['/app/projects/[id]/model'],
    clicks: [
      'model-card-open', 'model-measure', 'model-section', 'model-element-properties', 'model-details-structure', 'model-capture',
      'model-copy-link', 'model-cube-turn', 'model-version-open',
    ],
    operations: ['bim-model-list', 'bim-model-get', 'bim-model-source-get', 'bim-model-shape-get', 'document-model-get'],
    proof: 'ui/features/bim/components/model-view.spec.tsx',
  },
  'model.tables': {
    partOf: 'model.viewer',
    uses: [{ event: 'report_exported', where: { kind: ['room_schedule'] } }],
    clicks: ['model-schedule-export', 'model-details-tables'],
    proof: 'bff/bim/schedule.spec.ts',
  },
  'model.check': {
    partOf: 'model.viewer',
    uses: ['model_check_run', 'model_check_exported'],
    clicks: ['model-check-ask', 'model-check-export-bcf', 'bim-confirm-save', 'model-details-check'],
    operations: ['bim-check-list', 'bim-check-confirm', 'bim-check-withdraw', 'bim-checks-export'],
    proof: 'ui/features/bim/components/ifc-compliance-panel.spec.tsx',
  },
  'model.marks': {
    partOf: 'model.viewer',
    uses: ['annotations_bcf_exported', 'annotations_bcf_imported'],
    clicks: [
      'model-annotate', 'model-element-annotate', 'model-details-marks', 'model-mark-start', 'model-mark-jump', 'model-marks-bcf-export',
      'model-marks-bcf-import', 'bcf-file-import', 'bcf-file-download',
    ],
    operations: ['annotation-viewpoint-get', 'annotation-viewpoint-snapshot-get', 'model-marks-bcf-export', 'model-marks-bcf-import'],
    proof: 'app/api/documents/[id]/annotations/bcf.route.spec.ts',
  },
  'model.in_chat': {
    partOf: 'model.viewer',
    opens: '/app/projects/[id]/chat',
    uses: ['bim_query_executed'],
    agentTools: ['bim_model_query', 'ifc_measure', 'ops__bim_model_query', 'ifc_query'],
    operations: ['bim-model-query'],
    proof: 'bff/bim/model-service.agent-query.spec.ts',
  },
  'model.cad': {
    flags: ['cad-connector'],
    uses: [
      'cad_installer_downloaded', 'cad_computer_connected', 'cad_project_linked', 'cad_copy_answered', 'cad_change_approved',
      { event: 'cad_change_dismissed', where: { by: ['person'] } }, 'cad_change_taken_back', 'cad_palette_opened',
    ],
    visits: ['/app/cad'],
    clicks: [
      'cad-change-details', 'cad-change-look-up', 'cad-change-propose-again', 'cad-change-row-show', 'cad-change-rows-toggle',
      'cad-code-connect', 'cad-code-create', 'cad-code-toggle', 'cad-devices-open', 'cad-highlight-clear', 'cad-installation-open',
      'cad-installer-again', 'cad-installer-download', 'cad-installer-download-other', 'cad-last-chat', 'cad-machine-connect',
      'cad-machine-disconnect', 'cad-model-copying', 'cad-model-link', 'cad-model-pick', 'cad-model-share', 'cad-model-share-decline',
      'cad-model-starter-ask', 'cad-model-unlink', 'cad-notice-go', 'cad-notice-link', 'cad-offer-dismiss', 'cad-offer-open',
      'cad-office-switch', 'cad-other-project', 'cad-overview-computers-open', 'cad-overview-rollout-open', 'cad-project-create',
      'cad-projects-open', 'cad-rollout-copy', 'cad-rollout-file', 'cad-rollout-open', 'cad-same-model-back', 'cad-same-model-choice',
      'cad-setup-again', 'cad-setup-leave', 'cad-setup-open', 'cad-setup-project', 'cad-sign-in', 'cad-without-model', 'user-menu-cad',
      'user-menu-cad-installation',
    ],
    operations: [
      'cad-read', 'cad-change-preview', 'cad-change-apply', 'cad-change-revert', 'cad-change-withdraw', 'cad-change-reveal', 'cad-check', 'cad-publish',
      'cad-show', 'cad-link', 'cad-unlink', 'cad-sharing', 'cad-copies-delete', 'organization-cad-reports-get',
      'organization-cad-reports-set', 'organization-cad-updates-get', 'organization-cad-updates-set', 'organization-computers-get',
      'organization-computer-end', 'organization-model-copies-get', 'organization-model-sharing-get',
      'organization-model-sharing-set',
    ],
    proof: 'bff/cad/journey.spec.ts',
  },
} as const satisfies Record<`model.${string}`, Feature>
