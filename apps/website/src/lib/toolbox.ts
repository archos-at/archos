import type { DraftingTool } from './drafting-tools'

export const OPENS: Record<DraftingTool, string> = {
  plans: 'document-revision-get#compare',
  notebook: 'memory-change#create',
  model: 'bim-model-query',
  loupe: 'workspace-search',
  compass: 'ifc-measure',
  envelope: 'mail-get#threads',
  clips: 'document-upload#file',
  stamp: 'document-version-change#submit',
  square: 'bim-check-get#list',
  roll: 'cross-project-search',
  ruler: 'drawing-measure',
  pencil: 'annotation-create',
}

export const KEPT = ['organization-change#settings', 'organization-get#usage', 'inbox-change#mark-read'] as const

export const FUNCTIONS_AT_LEAST = 350
