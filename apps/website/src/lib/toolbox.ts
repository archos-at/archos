export const OPENS = {
  plans: 'document-revision-get#compare',
  notebook: 'memory-change#create',
  loupe: 'workspace-search',
  envelope: 'mail-get#threads',
  stamp: 'document-version-change#submit',
  pencil: 'annotation-create',
} as const

export type OpenTool = keyof typeof OPENS

export const KEPT = ['organization-change#settings', 'organization-get#usage', 'inbox-change#mark-read'] as const

export const FUNCTIONS_AT_LEAST = 350
