import type { Feature } from '../feature'

export const AUTOMATION = {
  'automation.tasks': {
    flags: ['skills', 'task-automation'],
    uses: [
      'job_created', 'job_updated', 'job_enabled_changed', 'job_run_submitted', 'job_deleted',
      { event: 'job_run_finished', where: { output: ['chat', null] } }, 'task_pinned', 'task_template_saved', 'task_template_edited',
      'task_template_deleted', 'task_template_customized', 'task_template_followed',
    ],
    visits: ['/app/projects/[id]/automation', '/app/projects/[id]/automation/recommended', '/app/projects/[id]/jobs'],
    clicks: [
      'job-save', 'tasks-new', 'task-board-row', 'task-board-runs', 'task-page-back', 'task-runs-back', 'run-page-back',
      'run-page-promote', 'run-ledger-row', 'run-result-latest', 'run-result-open', 'run-result-thread', 'task-page-toggle-enabled',
      'wizard-save-and-run', 'template-set-up', 'task-board-rerun', 'task-page-rerun-latest', 'rerun-latest', 'rerun-exact',
      'rerun-change', 'run-ledger-repeat', 'task-page-pin', 'task-page-save-template', 'template-manage', 'template-edit',
      'template-edit-save', 'template-delete', 'task-template-customize', 'task-template-follow', 'task-page-running-follow',
      'grounding-add', 'grounding-apply', 'grounding-norm', 'grounding-norm-pick',
    ],
    operations: ['task-create'],
  },
  'automation.skills': {
    flags: ['skills'],
    uses: ['skill_created', 'skill_updated', 'skill_deleted', 'skill_enabled_changed'],
    visits: ['/app/projects/[id]/skills', '/app/projects/[id]/settings/skills'],
    clicks: ['skill-open', 'skill-toggle', 'skill-save', 'new-skill'],
  },
} as const satisfies Record<`automation.${string}`, Feature>
