'use client'

import { useEffect, useRef, useState, type FC, type ReactNode } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Minus,
  PanelLeft,
  Plus,
  RectangleVertical,
  Search,
  Shrink,
  X,
} from 'lucide-react'
import {
  FloatingToolbar,
  ToolbarDivider,
  ToolbarField,
  ToolbarIconButton,
  TOOLBAR_WORD,
  ToolbarText,
  ToolbarTextButton,
} from '@/components/ui/floating-toolbar'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import { cn } from '@/lib/utils'
import { isFitted, MIN_ZOOM, type FitMode } from '../lib/pdf-zoom'

export interface PdfControlsProps {
  pageCount: number | null
  currentPage: number
  onPage: (page: number) => void
  onRevealPassage?: () => void
  zoom: number
  maxZoom: number
  fit: FitMode
  onZoomStep: (direction: 1 | -1) => void
  onResetZoom: () => void
  onToggleFit: () => void
  searchOpen: boolean
  onToggleSearch: () => void
  railOpen: boolean
  hasRail?: boolean
  onToggleRail: () => void
  lead?: ReactNode
  leadFirst?: boolean
  note?: ReactNode
  mode?: 'full' | 'compact' | 'plan'
  zoomLead?: ReactNode
  trail?: ReactNode
}

export const PdfControls: FC<PdfControlsProps> = ({
  pageCount,
  currentPage,
  onPage,
  onRevealPassage,
  zoom,
  maxZoom,
  fit,
  onZoomStep,
  onResetZoom,
  onToggleFit,
  searchOpen,
  onToggleSearch,
  railOpen,
  onToggleRail,
  hasRail = true,
  lead,
  leadFirst = false,
  note = null,
  mode = 'full',
  zoomLead,
  trail,
}) => {
  const t = useTranslations(knowledgeCopy)
  const coarse = useMediaQuery('(pointer: coarse)')
  const compact = mode === 'compact'
  const ready = pageCount !== null
  const zoomStep = (direction: 1 | -1, className?: string) => (
    <ToolbarIconButton
      className={className}
      aria-label={t(direction > 0 ? 'viewer.zoomIn' : 'viewer.zoomOut')}
      title={t(direction > 0 ? 'viewer.zoomIn' : 'viewer.zoomOut')}
      aria-keyshortcuts={direction > 0 ? '+' : '-'}
      disabled={!ready || (direction > 0 ? zoom >= maxZoom - 1e-6 : zoom <= MIN_ZOOM + 1e-6)}
      onClick={() => onZoomStep(direction)}
    >
      {direction > 0 ? <Plus aria-hidden /> : <Minus aria-hidden />}
    </ToolbarIconButton>
  )
  const percent = useNumberFormats(useLocale().locale).percent(Math.round(zoom * 100) / 100)
  const zoomRow = leadFirst ? 'phone:hidden' : undefined
  const resetZoom = (
    <ToolbarTextButton
      onClick={onResetZoom}
      disabled={!ready}
      aria-label={isFitted(zoom) ? t('viewer.zoomFitted', { percent }) : t('viewer.zoomReset', { percent })}
      aria-keyshortcuts="Control+0 Meta+0"
      className={compact ? 'text-muted-foreground px-1.5' : cn('w-11', zoomRow)}
    >
      {percent}
    </ToolbarTextButton>
  )
  const pages = (
    <>
      <ToolbarIconButton
        aria-label={t('viewer.previousPage')}
        title={t('viewer.previousPage')}
        disabled={!ready || currentPage <= 1}
        onClick={() => onPage(currentPage - 1)}
      >
        <ChevronLeft aria-hidden />
      </ToolbarIconButton>
      {ready ? <PageField current={currentPage} count={pageCount} onPage={onPage} /> : <ToolbarText>{t('viewer.loading')}</ToolbarText>}
      <ToolbarIconButton
        aria-label={t('viewer.nextPage')}
        title={t('viewer.nextPage')}
        disabled={!ready || currentPage >= (pageCount ?? 1)}
        onClick={() => onPage(currentPage + 1)}
      >
        <ChevronRight aria-hidden />
      </ToolbarIconButton>
    </>
  )
  if (mode === 'plan') {
    const turning = (pageCount ?? 1) > 1
    const zoomed = ready && !isFitted(zoom)
    const steps = ready && !coarse
    const placed = turning || zoomed || steps || Boolean(onRevealPassage)
    if (!lead && !placed && !note) return null
    return (
      <div
        role="group"
        aria-label={t('viewer.controls')}
        data-testid="pdf-floating-toolbar"
        className="flex max-w-full flex-col-reverse items-center gap-2"
      >
        {lead && (
          <FloatingToolbar data-testid="pdf-plan-words" className="pointer-events-auto max-w-full">
            {lead}
          </FloatingToolbar>
        )}
        {note}
        {placed && (
          <FloatingToolbar data-testid="pdf-plan-place" className="pointer-events-auto max-w-full flex-wrap justify-center">
            {turning && (
              <>
                <ToolbarIconButton
                  data-attr="pdf-plan-pages-toggle"
                  className={cn('@max-3xl:hidden phone:hidden', !hasRail && 'hidden')}
                  aria-pressed={railOpen}
                  aria-label={t(railOpen ? 'viewer.hidePages' : 'viewer.showPages')}
                  title={t(railOpen ? 'viewer.hidePages' : 'viewer.showPages')}
                  onClick={onToggleRail}
                  disabled={!ready}
                >
                  <PanelLeft aria-hidden />
                </ToolbarIconButton>
                {pages}
              </>
            )}
            {onRevealPassage && (
              <ToolbarTextButton
                data-attr="pdf-plan-passage-show"
                data-testid="pdf-plan-passage-show"
                onClick={onRevealPassage}
                className={cn('text-foreground', TOOLBAR_WORD)}
              >
                <Crosshair aria-hidden />
                {t('viewer.toPassage')}
              </ToolbarTextButton>
            )}
            {(turning || onRevealPassage) && (steps || zoomed) && <ToolbarDivider />}
            {steps && zoomStep(-1)}
            {zoomed && (
              <ToolbarTextButton
                onClick={onResetZoom}
                aria-label={t('viewer.zoomReset', { percent })}
                aria-keyshortcuts="Control+0 Meta+0"
                title={t('viewer.zoomReset', { percent })}
                data-testid="pdf-fit-again"
                className={cn('text-foreground', TOOLBAR_WORD)}
              >
                <Shrink aria-hidden />
                {t('viewer.fitWord')}
                <span className="text-muted-foreground tabular-nums" data-testid="pdf-fit-percent">
                  {percent}
                </span>
              </ToolbarTextButton>
            )}
            {steps && zoomStep(1)}
          </FloatingToolbar>
        )}
      </div>
    )
  }
  if (compact) {
    return (
      <FloatingToolbar aria-label={t('viewer.controls')} data-testid="pdf-floating-toolbar" className="scrollbar-hide pointer-events-auto max-w-full overflow-x-auto">
        {lead}
        <ToolbarDivider />
        {(pageCount ?? 1) > 1 && (
          <>
            {pages}
            <ToolbarDivider />
          </>
        )}
        {zoomLead}
        {resetZoom}
        {trail}
      </FloatingToolbar>
    )
  }
  return (
    <FloatingToolbar
      aria-label={t('viewer.controls')}
      data-testid="pdf-floating-toolbar"
      className="scrollbar-hide pointer-events-auto max-w-full overflow-x-auto"
    >
      {lead && (
        <>
          {lead}
          <ToolbarDivider />
        </>
      )}
      {/* The rail is a wide-stage affordance: below the width the rail needs,
          the toggle would switch nothing on. */}
      <ToolbarIconButton
        className={cn('@max-3xl:hidden phone:hidden', !hasRail && 'hidden')}
        aria-pressed={railOpen}
        aria-label={t(railOpen ? 'viewer.hidePages' : 'viewer.showPages')}
        title={t(railOpen ? 'viewer.hidePages' : 'viewer.showPages')}
        onClick={onToggleRail}
        disabled={!ready}
      >
        <PanelLeft aria-hidden />
      </ToolbarIconButton>
      <ToolbarDivider className={cn('@max-3xl:hidden phone:hidden', !hasRail && 'hidden')} />

      {/* Page turning is the one thing every multi-page document needs, so it
          never drops out of the pill; a phone sheds the zoom steps instead
          (pinch does that). */}
      {pages}

      {onRevealPassage && (
        <>
          <ToolbarDivider />
          <ToolbarIconButton
            aria-label={t('viewer.toPassage')}
            title={t('viewer.toPassage')}
            onClick={onRevealPassage}
          >
            <Crosshair aria-hidden />
          </ToolbarIconButton>
        </>
      )}

      <ToolbarDivider className={zoomRow} />
      {zoomStep(-1, cn('pointer-coarse:@max-md:hidden', zoomRow))}
      {/* The level, and the way back to the fit: pressing it fits again. */}
      {resetZoom}
      {zoomStep(1, cn('pointer-coarse:@max-md:hidden', zoomRow))}
      <ToolbarIconButton
        className={cn('@max-xs:hidden', zoomRow)}
        aria-pressed={fit === 'page'}
        aria-label={t('viewer.fitPage')}
        title={t('viewer.fitPage')}
        disabled={!ready}
        onClick={onToggleFit}
      >
        <RectangleVertical aria-hidden />
      </ToolbarIconButton>

      <ToolbarDivider className={zoomRow} />
      <ToolbarIconButton
        className={zoomRow}
        aria-pressed={searchOpen}
        aria-label={t('viewer.search')}
        title={t('viewer.search')}
        aria-keyshortcuts="Control+F Meta+F"
        disabled={!ready}
        onClick={onToggleSearch}
      >
        <Search aria-hidden />
      </ToolbarIconButton>
    </FloatingToolbar>
  )
}

const PageField: FC<{ current: number; count: number; onPage: (page: number) => void }> = ({
  current,
  count,
  onPage,
}) => {
  const t = useTranslations(knowledgeCopy)
  const [draft, setDraft] = useState(String(current))
  const [shown, setShown] = useState(current)
  if (shown !== current) {
    setShown(current)
    setDraft(String(current))
  }
  const commit = (): void => {
    const next = Number.parseInt(draft, 10)
    if (Number.isFinite(next) && next !== current) onPage(next)
    else setDraft(String(current))
  }
  return (
    <label className="flex items-center gap-1 pl-1">
      <span className="sr-only">{t('viewer.pageInput', { count })}</span>
      <ToolbarField
        type="text"
        inputMode="numeric"
        enterKeyHint="go"
        autoComplete="off"
        data-testid="pdf-page-input"
        value={draft}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
        onBlur={commit}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
          if (event.key === 'Escape') setDraft(String(current))
        }}
        className="w-9 px-1 text-center"
      />
      <ToolbarText aria-hidden className="pl-0">
        {t('viewer.pageOfTotal', { count })}
      </ToolbarText>
    </label>
  )
}

export interface PdfSearchBarProps {
  query: string
  onQuery: (query: string) => void
  count: number | null
  active: number
  onStep: (direction: 1 | -1) => void
  onClose: () => void
  tooShort: boolean
}

export const PdfSearchBar: FC<PdfSearchBarProps> = ({
  query,
  onQuery,
  count,
  active,
  onStep,
  onClose,
  tooShort,
}) => {
  const t = useTranslations(knowledgeCopy)
  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])
  const status = tooShort
    ? ''
    : count === null
      ? t('viewer.searching')
      : count === 0
        ? t('viewer.searchNone')
        : t('viewer.searchCount', { index: active + 1, count })
  return (
    <FloatingToolbar
      role="search"
      aria-label={t('viewer.search')}
      data-testid="pdf-search-bar"
      className="arrives pointer-events-auto max-w-full"
    >
      <Search aria-hidden className="text-muted-foreground mx-1.5 size-3.5 shrink-0" />
      <ToolbarField
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={t('viewer.searchField')}
        placeholder={t('viewer.searchPlaceholder')}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            onStep(event.shiftKey ? -1 : 1)
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}
        className="w-36 min-w-0 shrink @md:w-48"
      />
      <ToolbarText
        role="status"
        aria-live="polite"
        data-testid="pdf-search-count"
        className={cn('min-w-12 text-center', count === null && 'inline-flex items-center gap-1')}
      >
        {count === null && !tooShort && <Spinner size="xs" aria-hidden />}
        {status}
      </ToolbarText>
      <ToolbarIconButton
        aria-label={t('viewer.searchPrevious')}
        title={t('viewer.searchPrevious')}
        disabled={!count}
        onClick={() => onStep(-1)}
      >
        <ChevronUp aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton
        aria-label={t('viewer.searchNext')}
        title={t('viewer.searchNext')}
        disabled={!count}
        onClick={() => onStep(1)}
      >
        <ChevronDown aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton aria-label={t('viewer.searchClose')} title={t('viewer.searchClose')} onClick={onClose}>
        <X aria-hidden />
      </ToolbarIconButton>
    </FloatingToolbar>
  )
}
