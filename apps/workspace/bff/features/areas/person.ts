import type { Feature } from '../feature'

export const PERSON = {
  'person.profile': {
    uses: ['whats_new_opted_out', 'whats_new_opted_in'],
    visits: ['/app/profile'],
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
  },
  'person.help': {
    opens: null,
    visits: ['/app/help', '/app/help/[useCase]', '/app/help/features/[area]/[feature]'],
    clicks: ['help-page-open', 'help-use-case-open', 'help-feature-open', 'help-feature-ask', 'answer-offer-help'],
  },
  'person.whats_new': {
    uses: ['whats_new_opened'],
    visits: ['/app/whats-new'],
  },
  'person.onboarding': {
    opens: null,
    uses: ['product_tour_completed', 'product_tour_skipped'],
    visits: ['/app/onboarding/organization'],
    clicks: ['first-steps-project-create', 'first-steps-colleague-invite'],
  },
  'person.product_feedback': {
    opens: null,
    uses: ['product_feedback_submitted', 'product_feedback_ticket_opened', 'product_feedback_reply_sent'],
  },
} as const satisfies Record<`person.${string}`, Feature>
