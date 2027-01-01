

import { AlertTriangle } from 'lucide-react'

import { InsetStage } from '@/components/ui/inset-stage'
import { FloatingNote } from '@/components/ui/floating-toolbar'

import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { REPLAY_BLOCK_CLASS } from '@/lib/analytics/posthog-config'

import { SIMILAR_PASSAGE_TEXT_MIN } from '@/lib/similar-passages/types'

import { MIN_SEARCH_QUERY, normalizePassage } from '../lib/passage-highlight'
import { useMediaQuery } from '@/hooks/use-media-query'
import { stepZoom, thumbStepZoom } from '../lib/pdf-zoom'

import { PageAhead } from './page-ahead'
import { PdfThumbnailRail, THUMBNAIL_RAIL_WIDTH } from './pdf-thumbnail-rail'
import { PdfControls, PdfSearchBar } from './pdf-viewer-toolbar'

import { didNotOpen } from './pdf-document-view-helpers'
import { PdfFailure, PdfPasswordPrompt, QuoteBar } from './pdf-document-view-chrome'
import { PdfPageCanvas } from './pdf-page-canvas'

import type { PdfDocumentViewController } from './use-pdf-document-view-controller'

const FOOT_CLEAR_PX = 16
const RAIL_HIDES = '@max-3xl:hidden phone:hidden'

export function PdfDocumentViewView({ controller }: { controller: PdfDocumentViewController }) {
  const { isInPlace, activeHit, announced, bleed, className, closeSearch, copied, copyQuote, currentPage, defaultAspect, doc, fit, fitAgain, goToPage, handleMiss, handlePassage, highlight, highlightColor, hit, hits, loadState, maxZoom, maxZoomRef, onFindSimilar, onKeyDown, onLoadError, onPaint, openSearch, page, namedPages, pageOverlay, pages, passageMissing, passagePage, ping, query, quote, quoteFormat, radius, railOpen, regionsOnPage, registerPage, registerWidth, revealCited, scrollRef, searchFocus, searchMarks, searchOpen, setAttempt, setContentNode, setFit, setPassword, setQuery, setRailOpen, setZoom, src, stackTransform, stepHit, t, targetWidth, stageHead, stageCorner, stageOverlay, onStageMenu, coveredFootPx, title, toolbarLead, toolbarNote, controls, toolbarZoomLead, toolbarTrail, viewSignal, zoom, zoomRef, zoomTo } = controller
  const coarse = useMediaQuery('(pointer: coarse)')
  if (didNotOpen(loadState) && onLoadError) return null
  if (didNotOpen(loadState) || loadState === 'locked' || loadState === 'wrong-password') {
    return (
      <div className={cn('@container flex min-h-0 min-w-0 flex-1 flex-col', REPLAY_BLOCK_CLASS, className)}>
        <InsetStage className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-4">
          {didNotOpen(loadState) ? (
            <PdfFailure
              missing={loadState === 'missing'}
              href={page ? `${src}#page=${page}` : src}
              onRetry={() => setAttempt((value) => value + 1)}
            />
          ) : (
            <PdfPasswordPrompt
              incorrect={loadState === 'wrong-password'}
              onSubmit={(value) => {
                setPassword(value)
                setAttempt((current) => current + 1)
              }}
            />
          )}
        </InsetStage>
      </div>
    )
  }

  const isHere = Boolean(doc) && isInPlace
  const showsRail = railOpen && controls !== 'compact'
  const expectsPages = !doc && (page ?? 1) > 1

  return (
    <div
      className={cn('@container flex min-h-0 min-w-0 flex-1 flex-col', REPLAY_BLOCK_CLASS, className)}
      onKeyDown={onKeyDown}
      data-pdf-viewer=""
    >
      <InsetStage className={cn('flex min-h-0 flex-1 flex-row', bleed && 'phone:rounded-none phone:border-0')}>
        {/* A rail of one thumbnail is a 150px column that says „1". */}
        {showsRail && expectsPages && <div aria-hidden className={cn(THUMBNAIL_RAIL_WIDTH, 'border-border border-r', RAIL_HIDES)} />}
        {doc && showsRail && doc.numPages > 1 && (
          <PdfThumbnailRail
            doc={doc}
            pages={pages}
            names={namedPages?.names ?? null}
            currentPage={currentPage}
            defaultAspect={defaultAspect}
            onSelect={goToPage}
            className={RAIL_HIDES}
          />
        )}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <PageAhead isHere={isHere} bleed={bleed}>
            {!doc && (
              <span className="animate-in fade-in-0 fill-mode-backwards inline-flex items-center gap-2 self-start text-sm text-neutral-600 delay-700 motion-reduce:animate-none">
                <Spinner size="sm" />
                {t('viewer.loading')}
              </span>
            )}
          </PageAhead>
          {/* Focusable on purpose. A bare scrollable div is not reachable by
              keyboard in most engines, so without a tabindex a keyboard-only
              reader could tab to the zoom buttons and still have no way to move
              through the document itself. `touch-pan-*`: one finger scrolls
              natively, two pinch the document rather than the page. */}
          <div
            ref={scrollRef}
            data-testid="pdf-scroll"
            data-page-keys=""
            tabIndex={0}
            role="group"
            aria-label={title}
            aria-keyshortcuts="Plus - Control+0 Meta+0 Control+F Meta+F"
            className={cn(
              'isolate flex min-h-0 w-full flex-1 flex-col touch-pan-x touch-pan-y overflow-auto overscroll-contain px-3 pt-4 data-panning:select-none data-panning:**:cursor-grabbing! focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset',
              coarse && toolbarNote ? 'pb-36' : 'pb-16',
              bleed &&
                'phone:pt-2 phone:pr-[max(0.25rem,env(safe-area-inset-right))] phone:pl-[max(0.25rem,env(safe-area-inset-left))]',
            )}
            style={coveredFootPx > 0 ? { paddingBottom: coveredFootPx + FOOT_CLEAR_PX } : undefined}
            onContextMenu={
              onStageMenu
                ? (event) => {
                    if (event.target instanceof Element && event.target.closest('[data-page]')) return
                    event.preventDefault()
                    const stage = event.currentTarget.parentElement?.getBoundingClientRect()
                    onStageMenu({ x: event.clientX - (stage?.left ?? 0), y: event.clientY - (stage?.top ?? 0) }, fitAgain)
                  }
                : undefined
            }
          >
            {/* `relative`: the quote bar is positioned against this stack, so it
                travels with the words it is offering to quote. `w-fit min-w-full`:
                zoomed past the frame, the stack is as wide as its widest page and
                scrolls sideways from its left edge instead of being clipped on
                both. */}
            <div ref={setContentNode} className={cn('relative mx-auto my-auto flex w-fit min-w-full shrink-0 flex-col items-center gap-3', isInPlace ? 'duration-base transition-opacity ease-out motion-reduce:transition-none' : 'opacity-0')}>
              {quote && (quoteFormat || onFindSimilar) && (
                <QuoteBar
                  selection={quote}
                  state={copied}
                  onCopy={quoteFormat ? () => void copyQuote() : undefined}
                  onFindSimilar={
                    onFindSimilar && quote.text.length >= SIMILAR_PASSAGE_TEXT_MIN
                      ? () => onFindSimilar({ text: quote.text, page: quote.page })
                      : undefined
                  }
                />
              )}
              {doc &&
                pages.map((number) => (
                  <PdfPageCanvas
                    key={number}
                    doc={doc}
                    pageNumber={number}
                    label={t('viewer.pageLabel', { page: number })}
                    name={namedPages?.names[number - 1]}
                    size={namedPages?.sizes[number - 1]}
                    targetWidth={targetWidth}
                    zoom={zoom}
                    defaultAspect={defaultAspect}
                    highlight={passagePage && Math.abs(number - passagePage) <= radius ? highlight : null}
                    highlightColor={highlightColor}
                    marks={hit?.page === number ? hit.rects : null}
                    searchMarks={searchMarks.get(number) ?? null}
                    regions={number === page ? regionsOnPage : null}
                    overlay={pageOverlay?.(number)}
                    fuzzy={hit?.page === number && hit.fuzzy}
                    ping={ping}
                    onPassage={handlePassage}
                    onMiss={handleMiss}
                    onBase={registerWidth}
                    onPaint={onPaint}
                    registerRef={registerPage}
                    frameRef={scrollRef}
                    viewSignal={viewSignal}
                    moving={stackTransform}
                  />
                ))}
            </div>
          </div>

          {/* Over the head of the stage: what is being looked for, and the one
              thing worth saying about a citation — that its passage could not
              be found. Over the document rather than in a row above it, so the
              row never steals the document's height. */}
          {(searchOpen || passageMissing || stageHead) && (
            <div
              data-testid="pdf-stage-head"
              className={cn(
                'pointer-events-none absolute inset-x-0 z-10 flex flex-col items-center gap-2 px-3',
                stageCorner ? 'top-14 pointer-coarse:top-17' : 'top-3',
              )}
            >
              {!searchOpen && !passageMissing && stageHead}
              {searchOpen && (
                <PdfSearchBar
                  key={searchFocus}
                  query={query}
                  onQuery={setQuery}
                  count={hits === null ? null : hits.length}
                  active={activeHit}
                  onStep={stepHit}
                  onClose={closeSearch}
                  tooShort={normalizePassage(query).length < MIN_SEARCH_QUERY}
                />
              )}
              {passageMissing && !searchOpen && (
                <FloatingNote data-testid="pdf-passage-missing">
                  <AlertTriangle aria-hidden />
                  {t('viewer.passageNotFound')}
                </FloatingNote>
              )}
            </div>
          )}

          {stageCorner && <div className="absolute top-3 left-3 z-30">{stageCorner}</div>}
          {stageOverlay}

          <div
            data-testid="pdf-controls-dock"
            data-controls-dock=""
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3',
              coveredFootPx > 0 && 'invisible',
            )}
          >
            <PdfControls
              pageCount={doc ? doc.numPages : null}
              currentPage={currentPage}
              onPage={goToPage}
              onRevealPassage={revealCited}
              zoom={zoom}
              maxZoom={maxZoom}
              fit={fit}
              onZoomStep={(direction) => zoomTo((coarse ? thumbStepZoom : stepZoom)(zoomRef.current, direction, maxZoomRef.current))}
              onResetZoom={fitAgain}
              onToggleFit={() => {
                setFit(fit === 'width' ? 'page' : 'width')
                stackTransform.finish()
                zoomRef.current = 1
                setZoom(1)
              }}
              searchOpen={searchOpen}
              onToggleSearch={() => (searchOpen ? closeSearch() : openSearch())}
              railOpen={railOpen}
              hasRail={doc ? doc.numPages > 1 : false}
              onToggleRail={() => setRailOpen((open) => !open)}
              lead={toolbarLead}
              note={toolbarNote}
              mode={controls}
              zoomLead={toolbarZoomLead}
              trail={toolbarTrail}
            />
          </div>
        </div>
      </InsetStage>
      <span className="sr-only" role="status" aria-live="polite" data-testid="pdf-page-announcement">
        {announced}
      </span>
    </div>
  )
}
