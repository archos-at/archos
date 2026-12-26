import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import type { Feature } from '../feature'

export const MAIL = {
  'mail.inbox': {
    flags: ['inbound-mail'],
    needs: DOCUMENT_WRITE_PERMISSIONS,
    uses: [
      'inbound_mail_decided', 'inbound_mail_reported', 'inbound_mail_filed_as_suggested', 'inbound_mail_details_opened',
      'inbound_mail_filed_outcome_opened', 'mail_thread_followed', 'mail_thread_original_downloaded', 'inbound_mail_received',
    ],
    visits: ['/app/projects/[id]/files/mail', '/app/projects/[id]/files/mail/[mailId]'],
    clicks: ['decision-file', 'decision-open', 'filing-next'],
    operations: [
      'inbound-mail-list', 'inbound-mail-get', 'inbound-mail-text-get', 'inbound-mail-part-content-get', 'inbound-mail-original-get',
      'inbound-mail-file', 'inbound-mail-dismiss', 'inbound-mail-restore', 'inbound-mail-report', 'mail-thread-list',
      'mail-thread-get', 'mail-thread-entry-original-get', 'mail-thread-entry-detach', 'mail-thread-follow', 'mail-thread-unfollow',
    ],
    proof: 'ui/features/inbound-mail/components/inbound-mail-workspace.spec.tsx',
  },
  'mail.address': {
    partOf: 'mail.inbox',
    uses: [
      'inbound_mail_address_created', 'inbound_mail_address_rotated', 'inbound_mail_address_forwards_changed',
      'inbound_mail_address_copied', 'inbound_mail_address_contact_saved',
    ],
    clicks: ['address-copy', 'address-create', 'address-save-contact', 'address-manage', 'inbound-mail-address-open'],
    operations: [
      'inbound-mail-address-get', 'inbound-mail-address-create', 'inbound-mail-address-delete', 'inbound-mail-address-rotate',
      'inbound-mail-address-forwards-set',
    ],
    proof: 'ui/features/inbound-mail/components/inbound-mail-address.spec.tsx',
  },
  'mail.parties': {
    flags: ['inbound-mail'],
    needs: DOCUMENT_WRITE_PERMISSIONS,
    clicks: ['mail-sender-party-ask', 'mail-sender-party-pick', 'mail-sender-party-create'],
    operations: [
      'project-parties-get', 'project-party-create', 'project-party-update', 'project-party-delete', 'project-party-address-create',
      'project-party-address-delete',
    ],
    proof: 'ui/features/inbound-mail/components/sender-party.spec.tsx',
  },
  'mail.topics': {
    partOf: 'mail.inbox',
    visits: ['/app/projects/[id]/topics', '/app/projects/[id]/topics/[topicId]'],
    clicks: [
      'topic-chips-add', 'topic-chips-pick', 'topic-chips-create', 'topic-chip-remove', 'topic-chip-open', 'topics-row-edit',
      'topics-row-merge', 'topics-row-delete', 'topic-page-choose',
    ],
    operations: [
      'project-topics-get', 'project-topic-get', 'project-topic-create', 'project-topic-update', 'project-topic-delete',
      'project-topic-merge', 'project-topic-split', 'project-topic-thread-add', 'project-topic-thread-remove',
      'project-topic-mail-add', 'project-topic-mail-remove', 'project-topic-mail-text-get', 'project-topic-agreement-propose',
      'project-topic-agreement-confirm', 'project-topic-agreement-revoke',
    ],
    proof: 'ui/features/documents/components/mail-thread/topic-chips.spec.tsx',
  },
  'mail.archive_import': {
    opens: '/app/projects/[id]/files',
    flags: ['mail-import'],
    needs: DOCUMENT_WRITE_PERMISSIONS,
    uses: [{ event: 'document_uploaded', where: { source: ['mail'] } }],
    clicks: ['mail-import-choose'],
    operations: [
      'mail-import-list', 'mail-import-get', 'mail-import-cancel', 'mail-import-start', 'mail-import-part-upload',
      'mail-import-complete',
    ],
    proof: 'bff/mail-import/service.spec.ts',
  },
} as const satisfies Record<`mail.${string}`, Feature>
