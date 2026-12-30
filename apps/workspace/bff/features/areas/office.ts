import type { Feature } from '../feature'

export const OFFICE = {
  'office.admin': {
    needs: [
      'org:settings:manage', 'org:members:manage', 'org:models:manage', 'org:budgets:manage', 'org:audit:view', 'org:downloads:view',
    ],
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
      'invitation-send', 'invitation-resend', 'invitation-withdraw',
    ],
    operations: [
      'quarantine-list', 'hold-list', 'hold-create', 'hold-release', 'organization-invitation-list', 'organization-colleague-invite',
      'organization-invitation-resend', 'organization-invitation-withdraw',
      'organization-member-list', 'organization-role-list', 'organization-role-create', 'organization-role-update',
      'organization-role-delete', 'organization-settings-get', 'organization-settings-update', 'organization-instructions-get',
      'organization-instructions-set', 'office-conventions-list', 'office-conventions-decide', 'organization-memory-list',
      'organization-memory-update', 'organization-memory-delete', 'organization-model-config-get', 'organization-model-config-set',
      'organization-model-search', 'organization-model-config-version-list', 'organization-model-config-version-activate',
      'organization-zdr-set', 'organization-llm-credential-list', 'organization-llm-credential-create',
      'organization-llm-credential-revoke', 'organization-llm-credential-verify', 'organization-llm-provider-mode-set',
      'organization-storage-get', 'organization-upload-screening-get', 'organization-upload-screening-set',
      'organization-confidential-release-get', 'organization-confidential-release-set', 'organization-deleted-folder-content-get',
      'organization-deleted-folder-content-set', 'organization-download-log-list', 'organization-download-log-retention-set',
      'organization-audit-portal-link-create', 'organization-failed-document-reingest', 'project-upload-screening-get',
      'project-upload-screening-set', 'document-quarantine-get', 'document-quarantine-allow-request', 'document-quarantine-allow',
      'quarantine-decide',
    ],
    proof: 'app/app/(shell)/organization/org-settings-form.spec.tsx',
  },
  'office.appearance': {
    needs: ['org:design-systems:manage', 'project:manage'],
    visits: ['/app/organization/design', '/app/projects/[id]/settings/design'],
    clicks: [
      'appearance-system-create', 'appearance-draft-save', 'appearance-draft-discard', 'appearance-accent-pick',
      'appearance-typeface-pick', 'appearance-font-change', 'appearance-language-pick', 'appearance-font-file-add',
      'appearance-file-upload', 'appearance-file-remove', 'appearance-samples-make', 'appearance-letterhead-upload',
      'appearance-offer-ask', 'appearance-offer-open', 'appearance-offer-dismiss', 'appearance-proposal-details',
      'appearance-proposal-earlier', 'appearance-proposal-revise', 'appearance-applied-try', 'appearance-applied-open',
      'appearance-chat-open', 'appearance-refusal-show', 'appearance-sheet-enlarge',
    ],
    operations: [
      'design-system-resolve', 'design-system-get', 'design-system-list', 'design-system-check', 'design-system-import',
      'design-system-create', 'design-system-update', 'design-system-file-put', 'design-system-file-delete', 'design-system-preview',
      'design-system-draft-preview', 'project-design-system-set', 'design-system-delete',
    ],
    proof: 'ui/features/design-systems/components/design-system-editor.spec.tsx',
  },
} as const satisfies Record<`office.${string}`, Feature>
