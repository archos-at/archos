export const WORK = {
  plans: ['document-revision-get#compare', 'annotation-create'],
  minutes: ['document-upload#page', 'annotation-create', 'memory-change#create'],
  precedent: ['cross-project-search'],
  weekly: ['task-change#create', 'issue-get#project-list'],
} as const

export type Work = keyof typeof WORK

export const KEPT = ['organization-change#settings', 'organization-get#usage', 'inbox-change#mark-read'] as const

export const FUNCTIONS_AT_LEAST = 350
