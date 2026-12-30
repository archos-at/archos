export { SearchWorkspace, type SearchWorkspaceProps } from './components/search-workspace'
export { SearchWorkspaceView, type SearchWorkspaceViewProps } from './components/search-workspace-view'
export { ShelfSearchBack } from './components/shelf-search-toggle'
export {
  PALETTE_ALL_RESULTS_VALUE,
  PALETTE_LATE_ANSWER_MS,
  PALETTE_LATE_HOLD_MS,
  PALETTE_RETRY_VALUE,
  PALETTE_SUGGESTION_VALUE,
  PaletteSearchResults,
  PaletteSearchStatus,
  PaletteRecentOpened,
  isPaletteHitValue,
  paletteHitValue,
  paletteHitHref,
  paletteHits,
} from './components/palette-search'
export { usePaletteSearch, useRecentOpened } from './hooks/use-palette-search'
export { useRememberOpenedDocument } from './hooks/use-remember-opened-document'
export { PaletteKinds, paletteKindQuery, type PaletteKind } from './components/palette-kinds'
export {
  ComposerSearchPicker,
  type ComposerSearchPickerHandle,
} from './components/composer-search-picker'
export { useDocumentReference } from './hooks/use-document-reference'
export { openedOwner } from './lib/recent-opened'
export { documentHitHref, searchHref, searchPageHref, withSearchOrigin } from './lib/search-hrefs'
export { postSearch } from './lib/search-client'
export { MetaLine, MetaPart, ResultRow, ResultSection, SearchNote } from './components/search-atoms'
export { MatchedSegments } from './components/match-mark'
export { SearchBackLink } from './components/search-back-link'
export { useShelfSearchMode } from './hooks/use-shelf-search-mode'
export { searchFolderOf, searchWithinOf, withSearchWithin, type SearchWithin } from './lib/search-within'
export type { SearchSurface } from './lib/search-surface'
export { UnderstoodChips, understoodLabel, understoodNone } from './components/understood-chips'
