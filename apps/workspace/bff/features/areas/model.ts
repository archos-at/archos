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
  },
  'model.tables': {
    partOf: 'model.viewer',
    uses: [{ event: 'report_exported', where: { kind: ['room_schedule'] } }],
    clicks: ['model-schedule-export', 'model-details-tables'],
  },
  'model.check': {
    partOf: 'model.viewer',
    uses: ['model_check_run', 'model_check_exported'],
    clicks: ['model-check-ask', 'model-check-export-bcf', 'bim-confirm-save', 'model-details-check'],
    operations: ['bim-check-list', 'bim-check-confirm'],
  },
  'model.marks': {
    partOf: 'model.viewer',
    uses: ['annotations_bcf_exported', 'annotations_bcf_imported'],
    clicks: [
      'model-annotate', 'model-element-annotate', 'model-details-marks', 'model-mark-start', 'model-mark-jump', 'model-marks-bcf-export',
      'model-marks-bcf-import', 'bcf-file-import', 'bcf-file-download',
    ],
  },
  'model.in_chat': {
    partOf: 'model.viewer',
    opens: '/app/projects/[id]/chat',
    uses: ['bim_query_executed'],
    agentTools: ['bim_model_query', 'ifc_measure', 'ops__bim_model_query', 'ifc_query'],
    operations: ['bim-model-query'],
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
  },
} as const satisfies Record<`model.${string}`, Feature>
