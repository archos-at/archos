import type { ReactNode } from 'react'

import type { PageRegion } from '@/shared/page-region'

export interface PagePaint {
  phase: 'first' | 'detail'
  page: number
  ms: number
  operators: number
  megapixels: number
  sampled: number
}

export interface PdfDocumentViewProps {
  src: string
  /** `src` may be a picture: it is fetched whole, and a picture is shown as a page of its own. */
  picture?: boolean
  title: string
  page?: number | null
  highlight?: string | null
  highlightColor?: string
  regions?: readonly PageRegion[] | null
  zoomToRegion?: boolean
  quoteFormat?: (quote: { text: string; page: number }) => string
  onFindSimilar?: (passage: { text: string; page: number }) => void
  onLoadError?: () => void
  bleed?: boolean
  pageOverlay?: (page: number) => ReactNode
  toolbarLead?: ReactNode
  toolbarNote?: ReactNode
  /** `compact`: the pill a drawing review shows, tools, then `toolbarZoomLead` with the zoom, then `toolbarTrail`; no rail, search or zoom steps.
   * `plan`: the one view's bar, `toolbarLead` alone, page turning only for a set of pages and the zoom only once zoomed away from the fit; search comes through `searchRequest`. */
  controls?: 'full' | 'compact' | 'plan'
  searchRequest?: number
  toolbarZoomLead?: ReactNode
  toolbarTrail?: ReactNode
  stageHead?: ReactNode
  stageCorner?: ReactNode
  stageOverlay?: ReactNode
  onStageMenu?: (at: { x: number; y: number }, fit: () => void) => void
  coveredFootPx?: number
  sheetIsAboutFocus?: boolean
  focus?: { page: number; x?: number; y: number; key: string | number; instant?: boolean; anchor?: number; box?: PageRegion['box']; fill?: boolean; /** Frames the box the same from wherever the reader stands, also when that means stepping back. */ alone?: boolean; whole?: boolean; /** Returns to the view the last box was reached from, unless the reader has moved since. */ back?: 'home' | 'stay' } | null
  onViewport?: (viewport: { page: number; y: number }) => void
  onPainted?: (paint: PagePaint) => void
  className?: string
}
