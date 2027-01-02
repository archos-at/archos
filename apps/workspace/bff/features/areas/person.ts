import type { Feature } from '../feature'

export const PERSON = {
  'person.profile': {
    uses: ['whats_new_opted_out', 'whats_new_opted_in'],
    visits: ['/app/profile'],
    operations: ['user-preference-get', 'user-preference-update'],
    proof: 'app/app/(shell)/profile/viewer-actions-settings.spec.tsx',
  },
  'person.connectors': {
    flags: ['connectors'],
    visits: ['/app/profile/connectors'],
    clicks: [
      'add-connector-open', 'add-connector-browse', 'add-connector-own', 'directory-entry', 'connector-store-own',
      'connector-store-address', 'connector-store-by-hand', 'connector-form-submit', 'connector-sign-in', 'connector-disconnect',
      'connector-office-manage', 'connector-tools-reload', 'connector-call-allow-always', 'connector-approval-allow-once',
      'connector-approval-decline', 'connector-approval-go-on', 'connector-approval-retry', 'connector-approval-more',
      'connector-call-line-toggle',
    ],
    agentTools: ['ops__connector_tool_find', 'ops__connector_call'],
    operations: [
      'connector-overview-get', 'connector-get', 'connector-directory-search', 'connector-add', 'connector-remove',
      'connector-sign-in', 'connector-sign-out', 'connector-tools-refresh', 'connector-setting-set', 'connector-tool-find',
      'connector-call', 'connector-chat-get', 'connector-chat-set', 'organization-member-connectors-get',
      'organization-member-connectors-set',
    ],
    proof: 'ui/features/connectors/components/connectors-window.spec.tsx',
  },
  'person.help': {
    opens: null,
    visits: ['/app/help', '/app/help/[useCase]', '/app/help/features/[area]/[feature]'],
    clicks: ['help-page-open', 'help-use-case-open', 'help-feature-open', 'help-feature-ask', 'answer-offer-help'],
    operations: ['help-get'],
    proof: 'bff/features/help.spec.ts',
  },
  'person.whats_new': {
    uses: ['whats_new_opened'],
    visits: ['/app/whats-new'],
    operations: [
      'release-note-list', 'release-summary-unseen-get', 'release-summary-seen-mark', 'release-summary-notice-get',
      'release-summary-notice-set',
    ],
    proof: 'ui/features/whats-new/components/whats-new-list.spec.tsx',
  },
  'person.onboarding': {
    opens: null,
    uses: ['product_tour_completed', 'product_tour_skipped', 'invitation_accepted_in_app'],
    visits: ['/app/onboarding/organization'],
    clicks: ['first-steps-project-create', 'first-steps-colleague-invite', 'invited-office-join', 'invited-office-create-own'],
    proof: 'ui/features/onboarding/components/first-steps.spec.tsx',
  },
  'person.product_feedback': {
    opens: null,
    uses: ['product_feedback_submitted', 'product_feedback_ticket_opened', 'product_feedback_reply_sent'],
    operations: [
      'feedback-report-submit', 'feedback-report-list', 'feedback-office-report-list', 'feedback-thread-get', 'feedback-thread-reply',
    ],
    proof: 'ui/features/product-feedback/components/feedback-form.spec.tsx',
  },
} as const satisfies Record<`person.${string}`, Feature>
