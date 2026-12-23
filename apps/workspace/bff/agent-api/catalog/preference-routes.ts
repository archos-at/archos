export const PREFERENCE_ROUTES = {
  'preference-get': {
    'saved-searches': 'saved-search-list',
    'release-notes': 'release-note-list',
    user: 'user-preference-get',
    push: 'push-preference-get',
    'push-devices': 'push-device-list',
    'release-notice': 'release-summary-notice-get',
    'release-unseen': 'release-summary-unseen-get',
    'work-mode': 'work-mode-get',
  },
  'preference-change': {
    'saved-search-create': 'saved-search-create',
    'saved-search-update': 'saved-search-update',
    'saved-search-delete': 'saved-search-delete',
    user: 'user-preference-update',
    push: 'push-preference-update',
    'push-device-remove': 'push-device-remove',
    'release-notice': 'release-summary-notice-set',
    'release-seen': 'release-summary-seen-mark',
    'work-mode': 'work-mode-set',
  },
} as const
