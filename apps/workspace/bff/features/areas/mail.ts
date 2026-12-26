import type { Feature } from '../feature'

export const MAIL = {
  'mail.inbox': {
    flags: ['inbound-mail'],
    uses: [
      'inbound_mail_decided', 'inbound_mail_reported', 'inbound_mail_filed_as_suggested', 'inbound_mail_details_opened',
      'inbound_mail_filed_outcome_opened', 'mail_thread_followed', 'mail_thread_original_downloaded', 'inbound_mail_received',
    ],
    visits: ['/app/projects/[id]/files/mail', '/app/projects/[id]/files/mail/[mailId]'],
    clicks: ['decision-file', 'decision-open', 'filing-next'],
  },
  'mail.address': {
    flags: ['inbound-mail'],
    uses: [
      'inbound_mail_address_created', 'inbound_mail_address_rotated', 'inbound_mail_address_forwards_changed',
      'inbound_mail_address_copied', 'inbound_mail_address_contact_saved',
    ],
    clicks: ['address-copy', 'address-create', 'address-save-contact', 'address-manage', 'inbound-mail-address-open'],
  },
  'mail.parties': {
    clicks: ['mail-sender-party-ask', 'mail-sender-party-pick', 'mail-sender-party-create'],
  },
  'mail.topics': {
    flags: ['inbound-mail'],
    visits: ['/app/projects/[id]/topics', '/app/projects/[id]/topics/[topicId]'],
    clicks: [
      'topic-chips-add', 'topic-chips-pick', 'topic-chips-create', 'topic-chip-remove', 'topic-chip-open', 'topics-row-edit',
      'topics-row-merge', 'topics-row-delete', 'topic-page-choose',
    ],
  },
  'mail.archive_import': {
    flags: ['mail-import'],
    uses: [{ event: 'document_uploaded', where: { source: ['mail'] } }],
    clicks: ['mail-import-choose'],
  },
} as const satisfies Record<`mail.${string}`, Feature>
