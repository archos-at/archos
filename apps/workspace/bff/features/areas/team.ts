import type { Feature } from '../feature'

export const TEAM = {
  'team.sharing': {
    flags: ['collaboration'],
    opens: '/app/projects/[id]/chat',
    uses: ['resource_shared'],
    clicks: ['share-open', 'share-invite-add', 'share-escalate', 'share-leave', 'share-link-button'],
  },
  'team.mentions_assignments': {
    flags: ['collaboration'],
    opens: '/app/projects/[id]/chat',
    uses: ['mention_released', 'task_assigned'],
    clicks: ['mention-someone-open', 'assign-open', 'assign-to-me', 'assign-remove', 'assign-person-pick', 'assign-pick-self'],
    operations: ['assignment-add'],
  },
  'team.inbox': {
    visits: ['/app/inbox'],
    clicks: [
      'inbox-pass-on', 'inbox-opened-later', 'inbox-opened-done', 'inbox-opened-bring-back', 'inbox-remind', 'inbox-news-finish',
      'inbox-shelf-later', 'inbox-shelf-done', 'inbox-shelf-back', 'inbox-pane-back', 'inbox-steps-previous', 'inbox-steps-next',
      'inbox-load-more', 'inbox-opened-go', 'inbox-happened-open', 'inbox-later-cancel', 'inbox-mail-open', 'inbox-mail-select',
    ],
  },
  'team.push': {
    opens: '/app/profile',
    uses: ['push_device_registered', 'push_device_removed'],
    clicks: ['push-enable', 'push-device-toggle', 'push-device-remove'],
  },
} as const satisfies Record<`team.${string}`, Feature>
