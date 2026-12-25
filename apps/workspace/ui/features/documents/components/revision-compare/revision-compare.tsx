'use client'

import type { CSSProperties, JSX, KeyboardEvent } from 'react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { ArrowRight, ListChecks } from 'lucide-react'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { distinguishingTailLength } from '@/lib/text/middle-truncate'
import { sharedSheetName } from '@/lib/documents/sheet-name'
import { PHONE_ON_ITS_SIDE_QUERY, PHONE_QUERY } from '@/hooks/use-is-mobile'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useRevisionVisualChanges } from '../../hooks/use-revision-visual-changes'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { ChangeList, ChangesRail } from './change-list'
import type { MarkPlaces } from './mark-place'
import { RecheckList } from './recheck-list'
import { heldMoves } from './lib/findings'
import { PlanFindingsList } from './plan-findings'
import { usePlanFindings } from './use-plan-findings'
import { useMarkRecheck } from './use-mark-recheck'
import { StageBar, SwatchLabel } from './compare-atoms'
import { Stage, StageNotice, type Side } from './compare-stage'
import { MarkButton, ModeSwitch, PageNav, ZoomControl, type MarkState } from './compare-toolbar'
import { captureRevisionCompared } from './lib/compare-analytics'
import { compareKeyAction, keyBelongsToTarget } from './lib/keys'
import { openPageSource } from './lib/page-source'
import { readChangesFolded, readChosenMode, rememberChangesFolded, rememberChosenMode } from './lib/compare-memory'
import {
  FIT_ZOOM,
  clampPage,
  commonStage,
  fitScale,
  sideArrangement,
  hasPage,
  isFitZoom,
  largestView,
  nextZoom,
  pageSpan,
} from './lib/pages'
import {
  centeredScroll,
  groupByPage,
  mergeAnswers,
  numberRegions,
  regionsOnPage,
  type PageAnswer,
} from './lib/regions'
import { NEWER_INK, OLDER_INK, UNCHANGED_INK, paperVariables } from './lib/tint'
import { factsWords, wordedRegions } from '@/lib/documents/revision-change-words'
import { useActiveRegion } from './use-active-region'
import { usePageSize, usePageSource } from './use-page-sources'
import { useStageGestures } from './use-stage-gestures'
import { shownName, type CompareFile, type CompareMode, type CompareRegion, type PageSize, type SourceLoader } from './types'
import type { RecheckedMark } from '@/lib/annotations/recheck-wire'

export interface RevisionCompareProps {
  older: CompareFile
  newer: CompareFile
  onClose: () => void
  overlays?: readonly CompareRegion[]
  loadSource?: SourceLoader
  initialMode?: CompareMode
  initialPage?: number
  onOpenTextCompare?: () => void
}

const PANE_LABEL = 28
const PANE_GAP = 8
const FRAME_PADDING = 16
const WIDE_QUERY = '(min-width: 1024px)'

export function RevisionCompare({
  older,
  newer,
  onClose,
  overlays = [],
  loadSource = openPageSource,
  initialMode,
  initialPage = 1,
  onOpenTextCompare,
}: RevisionCompareProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const wide = useMediaQuery(WIDE_QUERY)
  const phone = useMediaQuery(PHONE_QUERY)
  const sideways = useMediaQuery(PHONE_ON_ITS_SIDE_QUERY)
  const reducedMotion = useReducedMotion()
  const descriptionId = useId()
  const keysId = useId()

  const [opener] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  )
  useEffect(
    () => () => {
      window.setTimeout(() => {
        if (opener?.isConnected) opener.focus()
      }, 0)
    },
    [opener],
  )

  const [attempts, setAttempts] = useState({ older: 0, newer: 0 })
  const olderState = usePageSource(older, loadSource, attempts.older)
  const newerState = usePageSource(newer, loadSource, attempts.newer)

  const [chosenMode, setChosenMode] = useState<CompareMode | null>(() => initialMode ?? readChosenMode())
  const [largestMode, setLargestMode] = useState<CompareMode | null>(null)
  const [changesOpen, setChangesOpen] = useState(false)
  const [changesFolded, setChangesFolded] = useState(readChangesFolded)
  const changesId = useId()
  const [page, setPage] = useState(initialPage)
  const [zoom, setZoom] = useState(FIT_ZOOM)
  const [drawnZoom, setDrawnZoom] = useState(FIT_ZOOM)
  const [divider, setDivider] = useState(50)
  const [area, setArea] = useState({ width: 0, height: 0 })

  const olderSource = olderState.status === 'ready' ? olderState.source : null
  const newerSource = newerState.status === 'ready' ? newerState.source : null
  const span = pageSpan(olderSource?.pageCount ?? 0, newerSource?.pageCount ?? 0)
  const current = clampPage(page, span.count)

  const olderSize = usePageSize(olderSource, current)
  const newerSize = usePageSize(newerSource, current)
  const stage = commonStage([olderSize, newerSize].filter((size): size is PageSize => size !== null))

  const visual = useRevisionVisualChanges(newer.id, older.id)
  const [askedPage, setAskedPage] = useState<number | null>(null)
  const [answers, setAnswers] = useState<ReadonlyMap<number, PageAnswer>>(() => new Map())
  if (visual.state === 'done' && askedPage !== null) {
    const known = answers.get(askedPage)
    if (!known || known.regions !== visual.regions || known.summary !== visual.summary) {
      setAnswers(
        new Map(answers).set(askedPage, {
          regions: visual.regions,
          summary: visual.summary,
          alignment: visual.alignment,
          facts: visual.facts,
          openings: visual.openings,
          moves: visual.moves,
        }),
      )
    }
  }
  const shown = useMemo(
    () => (answers.size > 0 ? wordedRegions(t, mergeAnswers(answers)) : [...overlays]),
    [answers, overlays, t],
  )
  const numbered = useMemo(() => numberRegions(shown), [shown])
  const groups = useMemo(
    () => {
      const sentences = new Map<number, readonly string[]>()
      const pageFacts = new Map<number, readonly string[]>()
      for (const [answered, answer] of answers) {
        if (answer.facts) pageFacts.set(answered, factsWords(t, answer.facts))
        else sentences.set(answered, answer.summary)
      }
      return groupByPage(numbered, sentences, pageFacts)
    },
    [numbered, answers, t],
  )
  const onPage = useMemo(() => regionsOnPage(numbered, current), [numbered, current])
  const activeRegion = useActiveRegion()
  const plan = usePlanFindings(answers, shown, current)
  const moved = useMemo(() => heldMoves(plan.findings.moves, numbered), [plan.findings.moves, numbered])
  const heldWords = useMemo(
    () => new Map([...moved.held].map(([number, moves]) => [number, moves.map(({ move }) => plan.words.move(move).measured)])),
    [moved, plan.words],
  )

  const recheck = useMarkRecheck(newer.id, older.id)
  const [shownMark, setShownMark] = useState<RecheckedMark | null>(null)
  const markPlace = useMemo<MarkPlaces | null>(
    () =>
      shownMark && shownMark.page === current
        ? {
            older: shownMark.place,
            newer: shownMark.placed,
            labels: {
              older: t('compare.recheck.placeOlder', { number: shownMark.number }),
              newer: t('compare.recheck.placeNewer', { number: shownMark.number }),
            },
          }
        : null,
    [shownMark, current, t],
  )
  const rechecking = recheck.state.status === 'done' && recheck.state.result.marks.length > 0

  const markPage = (target: number): void => {
    setAskedPage(target)
    void visual.run(target)
  }

  const contentRef = useRef<HTMLDivElement | null>(null)
  const areaRef = useRef<HTMLDivElement | null>(null)
  const blocked = olderState.status !== 'ready' || newerState.status !== 'ready'
  const settled = !blocked || [olderState.status, newerState.status].some((status) => status === 'failed' || status === 'not-comparable')
  const finalNotice = blocked && settled

  const chrome = { gap: PANE_GAP, label: PANE_LABEL, padding: FRAME_PADDING }
  const single = phone ? 'swipe' : 'overlay'
  if (chosenMode === null && largestMode === null && !blocked) {
    const largest = overlays.length > 0 ? single : largestView(area, stage, chrome, single)
    if (largest) setLargestMode(largest)
  }
  const mode: CompareMode = chosenMode ?? largestMode ?? single
  const modeSettled = chosenMode !== null || largestMode !== null || (area.width > 0 && area.height <= 0)
  const chooseMode = (next: CompareMode): void => {
    setChosenMode(next)
    rememberChosenMode(next)
  }

  useEffect(() => {
    if (largestMode === null) return
    const focused = document.activeElement
    if (!(focused instanceof HTMLElement) || !focused.matches('[data-testid^="mode-"]')) return
    contentRef.current?.querySelector<HTMLElement>(`[data-testid="mode-${largestMode}"]`)?.focus()
  }, [largestMode])

  useEffect(() => {
    const node = areaRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect?.width) setArea({ width: rect.width, height: rect.height ?? 0 })
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [blocked])

  const compared = useRef(false)
  useEffect(() => {
    if (blocked || !modeSettled || compared.current) return
    compared.current = true
    captureRevisionCompared(mode, newer.filename)
  }, [blocked, modeSettled, mode, newer.filename])

  const arrangement = sideArrangement(area, stage, chrome)
  const scale = !stage
    ? 0
    : mode === 'side'
      ? arrangement.scale * drawnZoom
      : fitScale({ width: area.width - FRAME_PADDING * 2, height: area.height - FRAME_PADDING * 2 }, stage, drawnZoom)

  const gliding = useRef(false)
  const held =
    plan.shown !== null ? findingSelector(plan.shown) : activeRegion.pinned !== null ? regionSelector(activeRegion.pinned) : undefined
  const { glideTo, keep } = useStageGestures(areaRef, {
    enabled: !blocked,
    view: mode,
    zoom: drawnZoom,
    scale,
    still: reducedMotion,
    onZoom: (next) => {
      setDrawnZoom(next)
      if (!gliding.current) setZoom(next)
      if (next === zoom) gliding.current = false
    },
    onPaper: () => {
      activeRegion.pin(null)
      plan.show(null)
      setShownMark(null)
    },
  })
  const zoomBy = (next: number): void => {
    gliding.current = true
    setZoom(next)
    glideTo(next, held)
  }
  const changeView = (next: CompareMode): void => {
    if (held && next !== mode) keep(held)
    const pinned = onPage.find(({ number }) => number === activeRegion.pinned)
    if (pinned && next === 'swipe') setDivider(middleOf(pinned.region))
    chooseMode(next)
  }

  const goToPage = useCallback((next: number) => setPage(clampPage(next, span.count)), [span.count])

  const reveal = useRef<string | null>(null)
  const [revealRequest, setRevealRequest] = useState(0)
  const showRegion = (number: number): void => {
    const entry = numbered.find((candidate) => candidate.number === number)
    setChangesOpen(false)
    plan.show(null)
    setShownMark(null)
    activeRegion.pin(number)
    if (entry) {
      goToPage(entry.region.page)
      setDivider(middleOf(entry.region))
    }
    reveal.current = regionSelector(number)
    setRevealRequest((request) => request + 1)
  }
  const showFinding = (key: string, page: number): void => {
    setChangesOpen(false)
    activeRegion.pin(null)
    setShownMark(null)
    plan.show(key)
    goToPage(page)
    reveal.current = findingSelector(key)
    setRevealRequest((request) => request + 1)
  }
  const showMark = (mark: RecheckedMark): void => {
    setChangesOpen(false)
    activeRegion.pin(null)
    plan.show(null)
    setShownMark(mark)
    goToPage(mark.page)
    reveal.current = `[data-testid="compare-mark-place"][data-side="${mark.placed ? 'newer' : 'older'}"]`
    setRevealRequest((request) => request + 1)
  }
  useEffect(() => {
    const selector = reveal.current
    if (selector === null) return
    const box = areaRef.current?.querySelector<HTMLElement>(selector)
    const frame = box?.closest<HTMLElement>('[data-compare-frame]')
    if (!box || !frame) return
    reveal.current = null
    const rect = frame.getBoundingClientRect()
    const target = centeredScroll(
      {
        left: rect.left,
        top: rect.top,
        width: frame.clientWidth,
        height: frame.clientHeight,
        scrollLeft: frame.scrollLeft,
        scrollTop: frame.scrollTop,
        scrollWidth: frame.scrollWidth,
        scrollHeight: frame.scrollHeight,
      },
      box.getBoundingClientRect(),
    )
    if (typeof frame.scrollTo === 'function') {
      frame.scrollTo({ ...target, behavior: reducedMotion ? 'auto' : 'smooth' })
    }
  }, [revealRequest, current, scale, mode, newerSize, reducedMotion, markPlace, plan.stage])

  useEffect(() => {
    if (!finalNotice) return
    const content = contentRef.current
    if (!content || (content.contains(document.activeElement) && document.activeElement !== content)) return
    content.querySelector<HTMLElement>('[data-compare-notice-action]')?.focus()
  }, [finalNotice])

  /** Until someone tabs, a shortcut must not put the keyboard's ring on whatever was clicked last. */
  const byPointer = useRef(true)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Tab') byPointer.current = false
    if (keyBelongsToTarget(event.key, event.target)) return
    const action = compareKeyAction(event)
    if (!action || (changesOpen && action.type !== 'changes')) return
    event.preventDefault()
    if (action.type === 'mode') {
      if (byPointer.current) contentRef.current?.focus({ preventScroll: true })
      changeView(action.mode)
    }
    else if (action.type === 'changes') toggleChanges()
    else if (action.type === 'edge') goToPage(action.edge === 'first' ? 1 : span.count)
    else goToPage(current + action.delta)
  }

  const sides: { older: Side; newer: Side } = {
    older: { file: older, source: olderSource, size: olderSize },
    newer: { file: newer, source: newerSource, size: newerSize },
  }

  const canMark = hasPage(olderSource?.pageCount ?? 0, current) && hasPage(newerSource?.pageCount ?? 0, current)
  const markState: MarkState =
    visual.state === 'loading' && askedPage !== null
      ? { kind: 'loading', page: askedPage }
      : answers.has(current)
        ? { kind: 'done', page: current }
        : canMark
          ? { kind: 'ready', page: current }
          : { kind: 'missing', page: current }
  const markButton = <MarkButton state={markState} onMark={() => markPage(current)} quiet={numbered.length > 0} className={wide ? undefined : 'w-full'} />
  const changeCount = numbered.length
  const markError =
    visual.state === 'error' && askedPage === current
      ? { message: t(markErrorKey(visual.errorStatus)), retryable: visual.errorStatus !== 409 }
      : null
  const loadingPage = visual.state === 'loading' ? askedPage : null
  const listed =
    wide && (numbered.length > 0 || groups.length > 0 || loadingPage !== null || markError !== null || rechecking || plan.count > 0)
  const panelOpen = listed && !changesFolded
  function toggleChanges(): void {
    if (!wide) {
      if (!blocked) setChangesOpen((open) => !open)
      return
    }
    if (!listed) return
    setChangesFolded(!changesFolded)
    rememberChangesFolded(!changesFolded)
  }
  const openingsList = <PlanFindingsList only="openings" findings={plan.findings} words={plan.words} shown={plan.shown} onShow={showFinding} onPreview={plan.preview} />
  const findingsList = (
    <PlanFindingsList only="moves" findings={{ ...plan.findings, moves: moved.loose }} words={plan.words} shown={plan.shown} onShow={showFinding} onPreview={plan.preview} />
  )
  const recheckList = <RecheckList recheck={recheck} shown={shownMark?.annotationId ?? null} onShow={showMark} />
  const sheetName = sharedSheetName(older.filename, newer.filename)
  const changesButton = (
    <ChangesButton
      label={t('compare.changesRegion')}
      count={changeCount}
      busy={loadingPage !== null}
      open={changesOpen}
      onOpen={() => setChangesOpen(true)}
      className={phone ? 'w-full justify-center' : undefined}
    />
  )

  const sheetControls = (
    <>
      {!blocked && span.count > 1 && <PageNav current={current} count={span.count} onPage={goToPage} />}
      <ZoomControl
        zoom={zoom}
        disabled={blocked}
        onStep={(direction) => zoomBy(nextZoom(zoom, direction))}
        onFit={() => zoomBy(FIT_ZOOM)}
      />
    </>
  )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        closeLabel={t('compare.close')}
        data-testid="revision-compare"
        aria-describedby={`${descriptionId} ${keysId}`}
        onKeyDown={onKeyDown}
        onPointerDownCapture={() => {
          byPointer.current = true
        }}
        ref={contentRef}
        style={{ outline: 'none', ...(paperVariables() as CSSProperties) }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const content = contentRef.current
          const target =
            content?.querySelector<HTMLElement>('[data-testid^="mode-"][data-state="on"]') ??
            content?.querySelector<HTMLElement>('[data-compare-notice-action]') ??
            content
          target?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener?.isConnected) opener.focus()
        }}
        mobilePresentation="fullscreen"
        className="top-0 left-0 h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 max-sm:rounded-none max-sm:border-0 sm:top-4 sm:left-4 sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-none sm:translate-x-0 sm:translate-y-0 phone:inset-0 phone:h-dvh phone:max-h-dvh phone:w-screen phone:rounded-none phone:border-0"
      >
        <DialogHeader
          className={cn(
            'gap-1 border-b px-4 py-3 pr-14 text-left sm:min-h-16 sm:justify-center lg:flex-row lg:justify-start lg:items-center lg:gap-4 lg:py-2',
            'phone:pt-[max(0.75rem,env(safe-area-inset-top))] phone:pr-[calc(env(safe-area-inset-right)+3.75rem)] phone:pl-[max(1rem,env(safe-area-inset-left))]',
            sideways && 'py-2',
          )}
        >
          <DialogTitle className={cn('text-base truncate', sideways && 'sr-only')} data-testid="compare-title">
            {sheetName ? t('compare.titleNamed', { name: sheetName }) : t('compare.title')}
          </DialogTitle>
          {wide && (
            <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm" aria-hidden data-testid="compare-versions">
              <MiddleTruncate text={shownName(older)} tail={distinguishingTailLength(shownName(older), shownName(newer))} />
              <ArrowRight className="size-3.5 shrink-0" />
              <MiddleTruncate text={shownName(newer)} tail={distinguishingTailLength(shownName(newer), shownName(older))} />
            </p>
          )}
          <DialogDescription id={descriptionId} className="sr-only" data-testid="compare-names">
            {t('compare.names', { older: shownName(older), newer: shownName(newer) })}
          </DialogDescription>
          <p id={keysId} className="sr-only">
            {t('compare.keysHint')}
          </p>
          {wide && !finalNotice && (
            <div className="ml-auto flex shrink-0 items-center gap-3" data-testid="compare-toolbar">
              <ModeSwitch mode={mode} onMode={changeView} />
              {!blocked && markButton}
            </div>
          )}
        </DialogHeader>

        {finalNotice || (wide && (blocked || !span.differs)) ? (
          <div />
        ) : (
          <div
            className="space-y-1.5 border-b px-4 py-2 phone:pr-[max(1rem,env(safe-area-inset-right))] phone:pl-[max(1rem,env(safe-area-inset-left))]"
            data-testid={wide ? undefined : 'compare-toolbar'}
          >
            {!wide && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2 max-sm:w-full">
                <ModeSwitch mode={mode} onMode={changeView} />
              </div>
              {phone && <div className="flex items-center gap-x-3 max-sm:w-full max-sm:justify-between">{sheetControls}</div>}
              {!wide && !phone && !blocked && <div className="ml-auto">{changesButton}</div>}
            </div>}
            {!blocked && span.differs && (
              <p className="text-warning text-xs" role="status" data-testid="compare-page-count-note">
                {t('compare.pageCountDiffers', {
                  older: olderSource?.pageCount ?? 0,
                  newer: newerSource?.pageCount ?? 0,
                })}
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-0 flex-col lg:flex-row">
          <div
            className="flex min-h-0 min-w-0 flex-1 flex-col phone:pb-[env(safe-area-inset-bottom)]"
            data-testid="compare-area"
          >
            <div ref={areaRef} className="min-h-0 flex-1">
              {blocked ? (
                <StageNotice
                  older={olderState.status}
                  newer={newerState.status}
                  olderName={shownName(older)}
                  newerName={shownName(newer)}
                  onRetry={() =>
                    setAttempts((tries) => ({
                      older: tries.older + (olderState.status === 'failed' ? 1 : 0),
                      newer: tries.newer + (newerState.status === 'failed' ? 1 : 0),
                    }))
                  }
                  onTextCompare={onOpenTextCompare ?? onClose}
                  hasTextCompare={onOpenTextCompare !== undefined}
                />
              ) : (
                <Stage
                  mode={mode}
                  arrangement={arrangement.direction}
                  sides={sides}
                  page={current}
                  stage={stage}
                  scale={scale}
                  divider={divider}
                  onDividerChange={setDivider}
                  regions={onPage}
                  alignment={answers.get(current)?.alignment ?? null}
                  markPlace={markPlace}
                  findings={plan.stage}
                  activeRegion={activeRegion}
                  pannable={!isFitZoom(zoom) && zoom > FIT_ZOOM}
                />
              )}
            </div>
            {!blocked && (
              <StageBar className={cn(phone && mode !== 'overlay' && 'hidden')}>
                {mode === 'overlay' && (
                  <>
                    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label={t('compare.legendLabel')} data-testid="compare-legend">
                      <SwatchLabel ink={OLDER_INK} title={shownName(older)}>
                        {t('compare.legendOlder')}
                      </SwatchLabel>
                      <SwatchLabel ink={NEWER_INK} title={shownName(newer)}>
                        {t('compare.legendNewer')}
                      </SwatchLabel>
                      <SwatchLabel ink={UNCHANGED_INK}>{t('compare.legendUnchanged')}</SwatchLabel>
                    </ul>
                  </>
                )}
                {mode !== 'overlay' && (
                  <span className="text-muted-foreground hidden text-xs md:inline pointer-coarse:hidden" aria-hidden>
                    {t('compare.keysHintVisible')}
                  </span>
                )}
                {!phone && <div className="ml-auto flex items-center gap-x-3">{sheetControls}</div>}
              </StageBar>
            )}
            {!wide && phone && !blocked && (
              <div className="border-t px-4 py-2 phone:pr-[max(1rem,env(safe-area-inset-right))] phone:pl-[max(1rem,env(safe-area-inset-left))]">
                {changesButton}
              </div>
            )}
          </div>
          {!finalNotice && listed && (
            <div
              className={cn(
                'duration-base flex shrink-0 justify-end overflow-hidden border-l transition-[width] ease-entrance motion-reduce:transition-none',
                panelOpen ? 'w-80' : 'w-12',
              )}
            >
              {panelOpen ? (
            <ChangeList
              groups={groups}
              current={current}
              activeRegion={activeRegion}
              onShow={showRegion}
              loadingPage={loadingPage}
              error={markError}
              onRetry={() => askedPage !== null && markPage(askedPage)}
              openings={openingsList}
              findings={findingsList}
              held={heldWords}
              recheck={recheckList}
              onFold={toggleChanges}
              id={changesId}
              className="animate-in fade-in-0 duration-base w-80 shrink-0 motion-reduce:animate-none"
            />
              ) : (
            <ChangesRail count={changeCount} busy={loadingPage !== null} controls={changesId} onUnfold={toggleChanges} />
              )}
            </div>
          )}
          {!finalNotice && !blocked && !wide && (
            <Sheet open={changesOpen} onOpenChange={setChangesOpen}>
              <SheetContent
                side="bottom"
                closeLabel={t('compare.close')}
                data-testid="compare-changes-sheet"
                style={paperVariables() as CSSProperties}
                className="max-h-[70dvh] gap-0 rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)] sm:mx-auto sm:max-w-xl"
              >
                <SheetHeader className="px-4 pt-4 pb-0">
                  <SheetTitle className="text-base">{t('compare.changesRegion')}</SheetTitle>
                  <SheetDescription className="sr-only">{t('compare.title')}</SheetDescription>
                </SheetHeader>
                <ChangeList
                  groups={groups}
                  current={current}
                  activeRegion={activeRegion}
                  onShow={showRegion}
                  loadingPage={loadingPage}
                  error={markError}
                  onRetry={() => askedPage !== null && markPage(askedPage)}
                  action={markButton}
                  openings={openingsList}
                  findings={findingsList}
                  held={heldWords}
                  recheck={recheckList}
                  className="min-h-0"
                />
              </SheetContent>
            </Sheet>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const regionSelector = (number: number): string => `[data-testid="compare-region"][data-region="${number}"]`

const middleOf = ({ x, w }: CompareRegion): number => Math.round((x + w / 2) * 100)

const findingSelector = (key: string): string =>
  `:is([data-testid="compare-finding-place"], [data-testid="compare-opening-place"])[data-finding="${key}"]`

function markErrorKey(status: number | null): 'compare.markNotRead' | 'compare.markUnavailable' | 'compare.markFailed' {
  if (status === 409) return 'compare.markNotRead'
  if (status === 502 || status === 503) return 'compare.markUnavailable'
  return 'compare.markFailed'
}

function ChangesButton({
  label,
  count,
  busy,
  open,
  onOpen,
  className,
}: {
  label: string
  count: number
  busy: boolean
  open: boolean
  onOpen: () => void
  className?: string
}): JSX.Element {
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-haspopup="dialog"
      aria-expanded={open}
      data-testid="compare-changes-open"
      onClick={onOpen}
      className={cn('shrink-0 gap-1.5 pointer-coarse:h-11', className)}
    >
      {busy ? <Spinner size="xs" aria-hidden /> : <ListChecks aria-hidden />}
      {label}
      {count > 0 && (
        <span className="bg-foreground text-background rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums">
          {count}
        </span>
      )}
    </Button>
  )
}
