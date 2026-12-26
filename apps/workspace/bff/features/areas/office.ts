import type { Feature } from '../feature'

export const OFFICE = {
  'office.admin': {
    uses: ['organization_created'],
    visits: [
      '/app/organization', '/app/organization/access', '/app/organization/budgets', '/app/organization/cad',
      '/app/organization/compliance', '/app/organization/connectors', '/app/organization/download-log', '/app/organization/enterprise',
      '/app/organization/models', '/app/organization/quarantine', '/app/organization/screening', '/app/organization/storage',
    ],
    clicks: [
      'access-to-computers', 'office-computer-end', 'office-computers-own', 'office-copies-delete', 'office-role-edit',
      'office-role-delete', 'office-quarantine-open', 'office-quarantine-release', 'office-quarantine-delete',
      'office-convention-confirm', 'office-convention-decline', 'office-convention-undo', 'office-download-log-retention-save',
      'custom-role-create', 'custom-role-save', 'upload-screening-save', 'office-connector-remove', 'office-connectors-own',
      'invitation-send',
    ],
  },
  'office.appearance': {
    visits: ['/app/organization/design', '/app/projects/[id]/settings/design'],
    clicks: [
      'appearance-system-create', 'appearance-draft-save', 'appearance-draft-discard', 'appearance-accent-pick',
      'appearance-typeface-pick', 'appearance-font-change', 'appearance-language-pick', 'appearance-font-file-add',
      'appearance-file-upload', 'appearance-file-remove', 'appearance-samples-make', 'appearance-letterhead-upload',
      'appearance-offer-ask', 'appearance-offer-open', 'appearance-offer-dismiss', 'appearance-proposal-details',
      'appearance-proposal-earlier', 'appearance-proposal-revise', 'appearance-applied-try', 'appearance-applied-open',
      'appearance-chat-open', 'appearance-refusal-show', 'appearance-sheet-enlarge',
    ],
  },
} as const satisfies Record<`office.${string}`, Feature>
