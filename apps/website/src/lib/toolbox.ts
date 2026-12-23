import type { DraftingTool } from './drafting-tools'

export const OPENS: Record<DraftingTool, string> = {
  plans: 'document-revision-get#compare',
  notebook: 'memory-change#create',
  loupe: 'workspace-search',
  envelope: 'mail-get#threads',
  stamp: 'document-version-change#submit',
  pencil: 'annotation-create',
}

export const KEPT = ['organization-change#settings', 'organization-get#usage', 'inbox-change#mark-read'] as const

export const FUNCTIONS_AT_LEAST = 350
