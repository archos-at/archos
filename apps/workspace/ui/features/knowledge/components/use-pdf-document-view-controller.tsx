import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

import { capturePosthog } from '@/lib/analytics/posthog'
import { useTranslations } from '@/i18n'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import { useMediaQuery } from '@/hooks/use-media-query'

import { ContentTransform } from '../lib/content-transform'
import type { PassageIndex } from '../lib/passage-highlight'
import { fitWidth, maxZoomFor, reachesPagesFromOutside, stepZoom, viewerKeyAction, type FitMode, type ViewerKeyAction } from '../lib/pdf-zoom'
import { useWheelButtonPan } from '../lib/use-wheel-button-pan'

import { usePdfDocumentLoad } from '../hooks/use-pdf-document-load'
import { usePdfPagePaints } from '../hooks/use-pdf-page-paints'
import { usePdfPageNavigation } from '../hooks/use-pdf-page-navigation'
import { usePdfPassageScroll } from '../hooks/use-pdf-passage-scroll'
import { useArrivesAtPassage } from '../hooks/use-arrives-at-passage'
import { usePassageLandingReport } from '../hooks/use-passage-landing-report'
import { usePassageAcrossDocument } from '../hooks/use-passage-across-document'
import { usePdfQuoteSelection } from '../hooks/use-pdf-quote-selection'
import { usePdfTextSearch } from '../hooks/use-pdf-text-search'
import { usePdfRegionFrame } from '../hooks/use-pdf-region-frame'
import { usePdfFocusFrame } from '../hooks/use-pdf-focus-frame'
import { usePdfGlide } from '../hooks/use-pdf-glide'
import { useNamedPages } from '../hooks/use-named-pages'
import { usePdfZoom } from '../hooks/use-pdf-zoom'

import {
  FIT_PAGE_PADDING,
  GUTTER,
  MAX_SEARCH_RADIUS,
  PLACEHOLDER_PAGE_ASPECT,
  TOUCH_GUTTER,
  createViewSignal,
  pagesWithin,
  type LoadState,
  type PassageHit,
  type QuoteSelection,
  type SearchHit,
  type ZoomAnchor,
} from './pdf-document-view-helpers'
import type { PdfDocumentViewProps } from './pdf-document-view-props'

export type { PdfDocumentViewProps } from './pdf-document-view-props'

/** The viewer itself, and the window or panel it stands in, which has a role only once it is shown. */
const VIEWER = '[data-pdf-viewer]'
const WINDOW_AROUND = '[role="dialog"], [role="complementary"]'

export function usePdfDocumentViewController(props: PdfDocumentViewProps) {
  const {
  src,
  picture = false,
  title,
  page,
  highlight,
  highlightColor,
  regions,
  quoteFormat,
  onFindSimilar,
  onLoadError,
  bleed = false,
  pageOverlay,
  toolbarLead,
  toolbarNote,
  controls = 'full',
  searchRequest = 0,
  toolbarZoomLead,
  toolbarTrail,
  stageHead,
  stageCorner,
  stageOverlay,
  onStageMenu,
  coveredFootPx = 0,
  sheetIsAboutFocus = true,
  focus,
  onViewport,
  onPainted,
  className,
  zoomToRegion = false,
  } = props
  const t = useTranslations(knowledgeCopy)
  const coarse = useMediaQuery('(pointer: coarse)')
  const gutter = coarse ? TOUCH_GUTTER : GUTTER
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [attempt, setAttempt] = useState(0)
  const [password, setPassword] = useState<string | null>(null)
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [chosenFit, setFit] = useState<FitMode | null>(null)
  const [railOpen, setRailOpen] = useState(true)
  const [hit, setHit] = useState<PassageHit | null>(null)
  const [defaultAspect, setDefaultAspect] = useState<number | null>(null)
  const [firstPageWidth, setFirstPageWidth] = useState<number | null>(null)
  const [ping, setPing] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const namedPages = useNamedPages(doc)
  const [announced, setAnnounced] = useState('')
  const [missed, setMissed] = useState<number[]>([])
  const [quote, setQuote] = useState<QuoteSelection | null>(null)
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchFocus, setSearchFocus] = useState(0)
  const [query, setQuery] = useState('')
  const [searchedQuery, setSearchedQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>([])
  const [activeHit, setActiveHit] = useState(0)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const quotedRef = useRef<string | null>(null)
  const foundRef = useRef(false)
  const pageRefs = useRef(new Map<number, HTMLDivElement>())
  const pageWidths = useRef(new Map<number, number>())
  const pageIndexes = useRef(new Map<number, PassageIndex>())
  const zoomRef = useRef(1)
  const anchorRef = useRef<ZoomAnchor | null>(null)
  const [stackTransform] = useState(() => new ContentTransform())
  const [viewSignal] = useState(createViewSignal)
  const currentPageRef = useRef(1)
  currentPageRef.current = currentPage
  const onPaint = usePdfPagePaints({ src, attempt, password, onPainted })

  usePdfDocumentLoad({
    src,
    picture,
    page,
    highlight,
    onLoadError,
    password,
    attempt,
    doc,
    setDoc,
    loadState,
    setLoadState,
    pageIndexes,
    foundRef,
    scrollRef,
    setHit,
    setMissed,
    setDefaultAspect,
    setFirstPageWidth,
    setFrame,
  })

  const fit: FitMode = chosenFit ?? (defaultAspect !== null && defaultAspect < 1 ? 'page' : 'width')
  const baseWidth = fitWidth({
    mode: fit,
    frameWidth: frame.width,
    frameHeight: frame.height,
    aspect: defaultAspect ?? PLACEHOLDER_PAGE_ASPECT,
    gutter,
    verticalPadding: FIT_PAGE_PADDING,
  })
  const targetWidth = frame.width > gutter ? baseWidth * zoom : 0
  const maxZoom = maxZoomFor({ pageWidth: firstPageWidth, fitWidth: baseWidth })
  const maxZoomRef = useRef(maxZoom)
  maxZoomRef.current = maxZoom

  const { setContentNode, zoomTo, fitAgain } = usePdfZoom({
    scrollRef,
    contentRef,
    pageRefs,
    anchorRef,
    zoomRef,
    maxZoomRef,
    stackTransform,
    viewSignal,
    doc,
    zoom,
    setZoom,
    maxZoom,
    targetWidth,
    frameWidth: frame.width,
  })

  const candidatePages =
    doc && page && highlight
      ? pagesWithin(page, MAX_SEARCH_RADIUS, doc.numPages)
      : []
  const nearMissed =
    !hit && candidatePages.length > 0 && candidatePages.every((number) => missed.includes(number))
  const across = usePassageAcrossDocument({
    doc,
    page,
    highlight,
    nearSearched: nearMissed ? candidatePages : null,
  })
  const passagePage = across.located ?? page

  const { registerPage, registerWidth, regionsOnPage, scrollToRegion, scrollToRects, revealPassage, handlePassage, handleMiss, radius } = usePdfPassageScroll({
    page,
    passagePage,
    regions,
    doc,
    missed,
    setMissed,
    hit,
    setHit,
    defaultAspect,
    setPing,
    scrollRef,
    pageRefs,
    pageWidths,
    foundRef,
    fitWidth: baseWidth,
  })

  usePdfRegionFrame({
    enabled: zoomToRegion,
    ready: Boolean(doc) && defaultAspect !== null && targetWidth > 0,
    page,
    regionsOnPage,
    scrollRef,
    pageRefs,
    zoomRef,
    maxZoomRef,
    setZoom,
    setPing,
  })

  const glide = usePdfGlide({ contentRef, pageRefs, zoomRef, setZoom, stackTransform, targetWidth })

  usePdfFocusFrame({
    focus,
    ready: Boolean(doc) && defaultAspect !== null && targetWidth > 0,
    scrollRef,
    pageRefs,
    zoomRef,
    maxZoomRef,
    glide,
    foot: sheetIsAboutFocus ? coveredFootPx : 0,
  })

  const position = doc ? t('viewer.pagePosition', { page: currentPage, count: doc.numPages }) : ''

  const { goToPage } = usePdfPageNavigation({
    focus,
    onViewport,
    position,
    doc,
    pagesSized: defaultAspect !== null && targetWidth > 0,
    setCurrentPage,
    setAnnounced,
    scrollRef,
    pageRefs,
  })

  const { copyQuote } = usePdfQuoteSelection({
    quoteFormat,
    onFindSimilar,
    doc,
    targetWidth,
    quote,
    setQuote,
    copied,
    setCopied,
    scrollRef,
    contentRef,
    quotedRef,
    currentPageRef,
  })

  const { stepHit, searchMarks, openSearch, closeSearch } = usePdfTextSearch({
    doc,
    query,
    setQuery,
    searchedQuery,
    setSearchedQuery,
    searchOpen,
    setSearchOpen,
    setSearchFocus,
    hits,
    setHits,
    activeHit,
    setActiveHit,
    pageIndexes,
    pageWidths,
    currentPageRef,
    scrollRef,
    scrollToRects,
  })

  useEffect(() => {
    if (searchRequest > 0) openSearch()
  }, [searchRequest, openSearch])

  useWheelButtonPan(scrollRef, Boolean(doc))

  const actionOf = useCallback(
    (event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>): ViewerKeyAction | null => {
      if (!doc) return null
      const target = event.target as HTMLElement
      const frameNode = scrollRef.current
      return viewerKeyAction(event, {
        inField: target.closest('input, textarea, [contenteditable="true"]') !== null,
        overflowsSideways: frameNode ? frameNode.scrollWidth > frameNode.clientWidth + 1 : false,
        atFirstPage: currentPageRef.current <= 1,
        atLastPage:
          currentPageRef.current >= doc.numPages ||
          (frameNode !== null && frameNode.scrollHeight > 0 && frameNode.scrollTop + frameNode.clientHeight >= frameNode.scrollHeight - 1),
      })
    },
    [doc],
  )
  const act = useCallback(
    (action: ViewerKeyAction): void => {
      if (!doc) return
      if (action.kind === 'search') return openSearch()
      if (action.kind === 'fit') return fitAgain()
      if (action.kind === 'zoom') return zoomTo(stepZoom(zoomRef.current, action.direction, maxZoomRef.current))
      const to = {
        next: currentPageRef.current + 1,
        previous: currentPageRef.current - 1,
        first: 1,
        last: doc.numPages,
      }[action.to]
      goToPage(to)
    },
    [doc, openSearch, fitAgain, zoomTo, goToPage],
  )
  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const action = event.defaultPrevented ? null : actionOf(event.nativeEvent)
      if (!action) return
      event.preventDefault()
      act(action)
    },
    [actionOf, act],
  )

  const outsideKey = useRef<(event: KeyboardEvent) => void>(() => {})
  useLayoutEffect(() => {
    outsideKey.current = (event) => {
      const pages = scrollRef.current?.parentElement?.closest(VIEWER)
      if (event.defaultPrevented || !pages || !(event.target instanceof Element) || pages.contains(event.target)) return
      if (!pages.closest(WINDOW_AROUND)?.contains(event.target)) return
      const action = actionOf(event)
      if (!action || !reachesPagesFromOutside(action, { key: event.key, aroundPages: event.target.contains(pages) })) return
      event.preventDefault()
      act(action)
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => outsideKey.current(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  const pages = useMemo(
    () => (doc ? Array.from({ length: doc.numPages }, (_, index) => index + 1) : []),
    [doc],
  )

  useEffect(() => {
    if (doc) capturePosthog('document_opened', { kind: picture ? 'image' : 'pdf', library: 'pdfjs' })
  }, [doc, picture])

  const passageMissing = !hit && across.exhausted
  const isInPlace = useArrivesAtPassage(doc, { seeksPassage: Boolean(page && highlight), isFound: hit !== null || passageMissing })
  usePassageLandingReport({ page, highlight, hit, passageMissing })

  const revealCited =
    hit || regionsOnPage
      ? () => {
          if (hit) return revealPassage(hit)
          setPing((previous) => previous + 1)
          scrollToRegion(true)
        }
      : undefined

  return {
    isInPlace,
    activeHit,
    announced,
    bleed,
    className,
    closeSearch,
    copied,
    copyQuote,
    currentPage,
    defaultAspect,
    doc,
    fit,
    fitAgain,
    goToPage,
    handleMiss,
    handlePassage,
    highlight,
    highlightColor,
    hit,
    hits,
    loadState,
    maxZoom,
    maxZoomRef,
    onFindSimilar,
    onKeyDown,
    onLoadError,
    onPaint,
    openSearch,
    page,
    namedPages,
    pageOverlay,
    pages,
    passageMissing,
    passagePage,
    ping,
    query,
    quote,
    quoteFormat,
    radius,
    railOpen,
    regionsOnPage,
    registerPage,
    registerWidth,
    revealCited,
    scrollRef,
    searchFocus,
    searchMarks,
    searchOpen,
    setAttempt,
    setContentNode,
    setFit,
    setPassword,
    setQuery,
    setRailOpen,
    setZoom,
    src,
    stackTransform,
    stepHit,
    t,
    targetWidth,
    title,
    toolbarLead,
    toolbarNote,
    controls,
    toolbarZoomLead,
    toolbarTrail,
    stageHead,
    stageCorner,
    stageOverlay,
    onStageMenu,
    coveredFootPx,
    viewSignal,
    zoom,
    zoomRef,
    zoomTo,
  }
}

export type PdfDocumentViewController = ReturnType<typeof usePdfDocumentViewController>
