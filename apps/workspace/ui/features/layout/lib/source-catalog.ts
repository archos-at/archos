import type { LayoutState } from '../types'

export const selectSourceCatalogSettled = (state: Pick<LayoutState, 'sourceCatalog'>): boolean =>
  state.sourceCatalog.phase === 'ready' || state.sourceCatalog.phase === 'failed'

export const selectKnowledgeLayerOpen = (
  state: Pick<LayoutState, 'sourceCatalog' | 'knowledgeLayerAvailable'>
): boolean => state.knowledgeLayerAvailable || !selectSourceCatalogSettled(state)
