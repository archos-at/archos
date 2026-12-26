import type { Feature } from '../feature'

export const PROJECTS = {
  'projects.overview': {
    uses: ['project_created'],
    visits: ['/app/projects', '/app/projects/[id]'],
    agentTools: ['cross_project_search', 'cross_project_brief', 'ops__cross_project_search', 'ops__cross_project_brief'],
  },
  'projects.setup': {
    uses: ['project_setup_completed'],
    visits: ['/app/projects/[id]/setup', '/app/projects/[id]/intake'],
    clicks: [
      'intake-next', 'intake-back', 'intake-save', 'intake-go-to', 'intake-pick-folder', 'intake-pick-files', 'intake-add-more',
      'project-setup-add-building', 'reading-add-documents', 'intake-start-unknown', 'intake-date-unknown', 'intake-date-accept',
      'intake-answer-open', 'setup-start-ask', 'setup-start-question', 'setup-start-profile', 'setup-start-leave', 'setup-start-back',
      'setup-start-site-later', 'setup-start-site-save', 'profile-contested-take', 'profile-contested-open', 'profile-gaps-toggle',
      'profile-gap-answer',
    ],
    agentTools: ['intake_needs', 'record_values', 'finish_intake'],
  },
  'projects.settings': {
    uses: [{ event: 'proposal_decided', where: { kind: ['project_profile'] } }, 'project_status_changed'],
    visits: ['/app/projects/[id]/settings', '/app/projects/[id]/settings/references', '/app/projects/[id]/referenzen'],
  },
  'projects.members': {
    uses: ['project_member_access_changed'],
    visits: ['/app/projects/[id]/members', '/app/projects/[id]/settings/members'],
    clicks: ['project-member-invite-office'],
  },
  'projects.decisions': {
    flags: ['decision-log'],
    uses: ['project_decision_recorded', 'project_decision_answered'],
  },
  'projects.usage': {
    uses: ['usage_notice_dismissed'],
    visits: ['/app/projects/[id]/settings/usage'],
  },
} as const satisfies Record<`projects.${string}`, Feature>
