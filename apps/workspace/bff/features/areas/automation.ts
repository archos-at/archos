import type { Feature } from '../feature'

export const AUTOMATION = {
  'automation.tasks': {
    flags: ['skills', 'task-automation'],
    needs: ['project:skills:manage', 'project:edit'],
    uses: [
      'job_created', 'job_updated', 'job_enabled_changed', 'job_run_submitted', 'job_deleted',
      { event: 'job_run_finished', where: { output: ['chat', null] } }, 'task_pinned', 'task_template_saved', 'task_template_edited',
      'task_template_deleted', 'task_template_customized', 'task_template_followed',
    ],
    visits: ['/app/projects/[id]/automation', '/app/projects/[id]/automation/recommended', '/app/projects/[id]/jobs'],
    clicks: [
      'job-save', 'tasks-new', 'task-board-row', 'task-board-runs', 'task-page-back', 'task-runs-back', 'run-link-back',
      'task-row-open', 'task-row-promote', 'run-ledger-open', 'task-page-toggle-enabled', 'wizard-save-and-run',
      'template-set-up', 'task-proposal-add-schedule', 'task-proposal-back', 'task-proposal-change', 'task-proposal-open-run',
      'task-proposal-open-task', 'run-approve', 'run-approval-open', 'run-of-chat-all',
      'run-ledger-repeat', 'task-page-pin', 'task-page-save-template', 'template-manage', 'template-edit', 'template-edit-save',
      'template-delete', 'task-template-customize', 'task-template-follow', 'grounding-add', 'grounding-apply', 'grounding-norm',
      'grounding-norm-pick',
    ],
    operations: [
      'task-list', 'task-get', 'task-create', 'task-delegate', 'task-update', 'task-delete', 'task-run-start',
      'project-task-run-list', 'task-run-review', 'task-run-get', 'task-run-cancel', 'task-template-list', 'task-template-save',
      'task-template-update', 'task-template-delete',
    ],
    proof: 'ui/features/tasks/components/tasks-panel.spec.tsx',
  },
  'automation.skills': {
    flags: ['skills'],
    uses: ['skill_created', 'skill_updated', 'skill_deleted', 'skill_enabled_changed'],
    visits: ['/app/projects/[id]/skills', '/app/projects/[id]/settings/skills'],
    clicks: ['skill-open', 'skill-toggle', 'skill-save', 'new-skill'],
    operations: [
      'skill-list', 'skill-search', 'skill-get', 'skill-invocable-list', 'skill-create', 'skill-update', 'skill-delete',
      'skill-curated-set-enabled', 'skill-review', 'skill-category-list', 'skill-category-create', 'skill-category-update',
      'skill-category-delete',
    ],
    proof: 'ui/features/skills/components/skills-section.spec.tsx',
  },
} as const satisfies Record<`automation.${string}`, Feature>
