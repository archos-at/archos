import type { Feature } from '../feature'

export const PROJECTS = {
  'projects.overview': {
    uses: ['project_created'],
    visits: ['/app/projects', '/app/projects/[id]'],
    agentTools: ['cross_project_search', 'cross_project_brief', 'ops__cross_project_search', 'ops__cross_project_brief'],
    operations: [
      'cross-project-search', 'cross-project-brief', 'project-list', 'project-get', 'project-delete', 'project-create',
      'project-overview-get', 'project-restore',
    ],
    proof: 'ui/components/projects/project-overview.spec.tsx',
  },
  'projects.setup': {
    needs: ['project:memory:write', 'project:edit'],
    uses: ['project_setup_completed'],
    visits: ['/app/projects/[id]/setup', '/app/projects/[id]/intake'],
    clicks: [
      'intake-next', 'intake-back', 'intake-save', 'intake-go-to', 'intake-pick-folder', 'intake-pick-files', 'intake-add-more',
      'project-setup-add-building', 'reading-add-documents', 'intake-start-unknown', 'intake-date-unknown', 'intake-date-accept',
      'intake-answer-open', 'intake-adjust-folders', 'intake-adjust-close', 'intake-other-folder', 'intake-background',
      'intake-mails-held', 'intake-mails-project',
      'intake-document-missing', 'intake-back-to-questions', 'setup-done-ask', 'setup-done-question', 'setup-done-answer',
      'setup-done-leave', 'setup-start-ask', 'setup-start-question', 'setup-start-profile', 'setup-start-leave', 'setup-start-back',
      'setup-start-site-later', 'setup-start-site-save', 'profile-contested-take', 'profile-contested-open', 'profile-gaps-toggle', 'profile-gap-answer',
    ],
    agentTools: ['intake_needs', 'record_values', 'finish_intake'],
    operations: [
      'project-base-get', 'project-base-confirm', 'address-search', 'site-resolve', 'project-intake-reading-needs',
      'project-intake-reading-record', 'project-intake-reading-withdraw', 'project-intake-reading-propose',
      'project-same-address-list', 'project-site-set', 'project-intake-definition-get', 'project-intake-get', 'project-intake-start',
      'project-intake-decide', 'project-intake-building', 'project-intake-complete', 'project-record-get', 'project-period-set',
      'project-person-add', 'project-person-update', 'project-person-delete',
    ],
    proof: 'ui/features/project-intake/components/intake-setup.spec.tsx',
  },
  'projects.settings': {
    uses: [{ event: 'proposal_decided', where: { kind: ['project_profile'] } }, 'project_status_changed'],
    visits: ['/app/projects/[id]/settings', '/app/projects/[id]/settings/references', '/app/projects/[id]/referenzen'],
    operations: [
      'cross-project-projects', 'project-rename', 'project-status-set', 'project-profile-get', 'project-profile-replace',
      'project-profile-patch', 'project-summary-generate',
    ],
    proof: 'ui/features/projects/components/project-lifecycle.spec.tsx',
  },
  'projects.members': {
    needs: ['project:members:manage', 'project:manage'],
    uses: ['project_member_access_changed'],
    visits: ['/app/projects/[id]/members', '/app/projects/[id]/settings/members'],
    clicks: ['project-member-invite-office'],
    operations: ['project-member-list', 'project-member-add', 'project-member-remove'],
    proof: 'ui/components/projects/project-members-form.spec.tsx',
  },
  'projects.usage': {
    needs: ['org:budgets:manage', 'project:manage'],
    uses: ['usage_notice_dismissed'],
    visits: ['/app/projects/[id]/settings/usage'],
    operations: [
      'organization-budget-get', 'organization-budget-set', 'organization-budget-remove', 'organization-usage-get',
      'organization-usage-notice-get',
    ],
    proof: 'ui/features/projects/components/settings/usage-settings.spec.tsx',
  },
} as const satisfies Record<`projects.${string}`, Feature>
