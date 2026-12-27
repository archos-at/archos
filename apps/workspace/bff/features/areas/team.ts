import type { Feature } from '../feature'

export const TEAM = {
  'team.sharing': {
    flags: ['collaboration'],
    opens: '/app/projects/[id]/chat',
    uses: ['resource_shared'],
    clicks: ['share-open', 'share-invite-add', 'share-escalate', 'share-leave', 'share-link-button'],
    operations: [
      'sharing-get', 'sharing-candidate-list', 'sharing-visibility-set', 'sharing-grant-add', 'sharing-grant-update',
      'sharing-grant-revoke',
    ],
    proof: 'bff/sharing/service.spec.ts',
  },
  'team.mentions_assignments': {
    flags: ['collaboration'],
    opens: '/app/projects/[id]/chat',
    uses: ['mention_released', 'task_assigned'],
    clicks: ['mention-someone-open', 'assign-open', 'assign-to-me', 'assign-remove', 'assign-person-pick', 'assign-pick-self'],
    operations: [
      'assignment-list', 'assignment-candidate-list', 'assignment-add', 'assignment-remove', 'conversation-awaiting-get',
      'conversation-mention-candidate-list', 'mention-request-release', 'agent-ask-create', 'agent-ask-get', 'agent-ask-cancel',
    ],
    proof: 'ui/features/layout/components/input-area-mentions.spec.tsx',
  },
  'team.inbox': {
    visits: ['/app/inbox'],
    clicks: [
      'inbox-pass-on', 'inbox-opened-later', 'inbox-opened-done', 'inbox-opened-bring-back', 'inbox-remind', 'inbox-news-finish',
      'inbox-shelf-later', 'inbox-shelf-done', 'inbox-shelf-back', 'inbox-pane-back', 'inbox-steps-previous', 'inbox-steps-next',
      'inbox-load-more', 'inbox-opened-go', 'inbox-happened-open', 'inbox-later-cancel', 'inbox-mail-open', 'inbox-mail-select',
    ],
    operations: [
      'inbox-list', 'inbox-summary-get', 'inbox-waiting-on-get', 'inbox-waiting-on-remind', 'inbox-unread-anchor-list',
      'inbox-item-mark-read', 'inbox-item-mark-unread', 'inbox-item-archive', 'inbox-item-restore', 'inbox-item-snooze',
      'inbox-item-unsnooze', 'inbox-archive-all', 'inbox-restore-all',
    ],
    proof: 'ui/features/collaboration/components/InboxWorkspace.spec.tsx',
  },
  'team.push': {
    opens: '/app/profile',
    uses: ['push_device_registered', 'push_device_removed'],
    clicks: ['push-enable', 'push-device-toggle', 'push-device-remove'],
    operations: ['push-device-list', 'push-device-remove', 'push-preference-get', 'push-preference-update'],
    proof: 'ui/features/notifications/components/notification-settings.spec.tsx',
  },
} as const satisfies Record<`team.${string}`, Feature>
