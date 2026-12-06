import type { ReactNode } from 'react'

import type { PageRegion } from '../lib/page-region'

export interface PdfDocumentViewProps {
  src: string
  title: string
  page?: number | null
  highlight?: string | null
  highlightColor?: string
  regions?: readonly PageRegion[] | null
  zoomToRegion?: boolean
  quoteFormat?: (quote: { text: string; page: number }) => string
  onFindSimilar?: (passage: { text: string; page: number }) => void
  onLoadError?: () => void
  ground?: 'stage' | 'host'
  bleed?: boolean
  pageOverlay?: (page: number) => ReactNode
  toolbarLead?: ReactNode
  toolbarLeadFirst?: boolean
  /** `compact`: the pill a drawing review shows, tools, then `toolbarZoomLead` with the zoom, then `toolbarTrail`; no rail, search or zoom steps. */
  controls?: 'full' | 'compact'
  toolbarZoomLead?: ReactNode
  toolbarTrail?: ReactNode
  stageHead?: ReactNode
  stageCorner?: ReactNode
  focus?: { page: number; x?: number; y: number; key: string | number; instant?: boolean; anchor?: number } | null
  onViewport?: (viewport: { page: number; y: number }) => void
  className?: string
}
