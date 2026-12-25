'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { AnimatePresence, motion, motionBase } from '@/components/motion'
import { paperInk } from '@/components/ui/avatar-identity'
import { COMMENT_PIN_ON_POINT, CommentPin } from '@/components/ui/comment-pin'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { regionAround } from '@/lib/annotations/region'
import { cn } from '@/lib/utils'
import type { CanvasAsk, CanvasAskRegion } from '../../hooks/use-canvas-ask'
import type { DocumentReview, ReviewDraft, ReviewTool } from '../../hooks/use-document-review'
import { sameItems, useStoreSelector } from '@/features/realtime/use-channel'
import type { ShownHighlight } from '../../hooks/use-document-room'
import type { TagLayout } from '../../lib/plan-tag-layout'
import { usePeerSelections } from '../../hooks/use-peer-selections'
import { at, box, placeCard, pointIn, tagFitsAbove, type CardAnchor } from '../../lib/review-overlay-geometry'
import { PageCompany } from './review-page-layer/page-company'
import { MeasureLayer } from './measure/measure-layer'
import { boxOfPoints, type PagePoint } from '@/lib/annotations/measure-shapes'
import { KeyboardAim, MIN_REGION } from './review-page-layer/keyboard-aim'
import { PageMarks } from './review-page-layer/page-marks'
import { SheetMenu, useMenuSpot, type SheetMenuHost } from './review-page-layer/sheet-menu'
import { focusDots, waitsOn } from '../../lib/review-balls'
import { drawnPins } from '../../lib/drawn-pins'
import { touchedIds } from '../../lib/revision-changes'

const LABEL_CLEARANCE_PX = 48

export {
  AGENT_REST_MS,
  agentCursorLabel,
  agentForShort,
  agentResting,
  CURSOR_IDLE_MS,
  isAgentPeer,
  peerSelections,
} from '../../lib/review-peer-state'
export { useRestedFor } from '../../hooks/use-rested-for'
export {
  CARD_SPAN,
  CARD_WIDTH,
  draftTagPlace,
  placeCard,
  SELECTION_TAG_NEAR,
  selectionTagged,
} from '../../lib/review-overlay-geometry'
export type { CardAnchor, CardSide } from '../../lib/review-overlay-geometry'
export { markInk } from './review-page-layer/page-marks'
export { pinLabel } from '../../lib/review-pin-label'

const POINT_SLOP = 8

const roomTool = (tool: ReviewTool) => (tool === 'ask' ? 'region' : tool === 'measure' ? 'point' : tool)

const withoutMouseEventsAfterTap = (tapped: HTMLElement): void =>
  tapped.addEventListener('touchend', (event) => event.preventDefault(), { once: true, passive: false })

export function ReviewPageLayer({
  page,
  review,
  focused,
  onPinByKeyboard,
  onPinCovered,
  aim,
  renderThread,
  renderAsk,
  onAsk,
  onRegionDrawn,
  blocked = false,
  dimmed = false,
  menu = null,
  tags = null,
  quiet = false,
  lens = true,
}: {
  page: number
  review: DocumentReview
  tags?: TagLayout | null
  quiet?: boolean
  lens?: boolean
  /** Where a frame drawn with „Fragen“ in hand goes; without it, the review's own composer. */
  onAsk?: (region: CanvasAskRegion) => void
  /** A region a word in hand framed for an Anmerkung, told as it becomes the draft. */
  onRegionDrawn?: (region: CanvasAskRegion) => void
  /** The right-click menus on the paper and on a pin (v13). */
  menu?: SheetMenuHost | null
  blocked?: boolean
  dimmed?: boolean
  focused: boolean
  onPinByKeyboard?: () => void
  onPinCovered?: () => void
  aim?: { y: number; key: number } | null
  renderThread?: (anchor: CardAnchor) => JSX.Element | null
  renderAsk?: (ask: CanvasAsk, anchor: CardAnchor) => JSX.Element | null
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const layerRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const pressRef = useRef<{ pointers: Set<number>; start: { x: number; y: number; clientX: number; clientY: number } | null; cancelled: boolean }>({
    pointers: new Set(),
    start: null,
    cancelled: false,
  })
  const { annotations, tool, draft, selectedId, hoveredId, room, focus, listed, findingFilter, piloti: agent, select, setDraft, hover, unread } = review
  const { sendCursor, sendDraft } = room
  const selfUserId = room.self?.userId ?? null
  const highlights = useStoreSelector(
    room.highlights,
    useCallback((shown: readonly ShownHighlight[]) => shown.filter((highlight) => highlight.page === page), [page]),
    sameItems
  )
  const selections = usePeerSelections(room, selfUserId)
  const menuSpot = useMenuSpot(layerRef, page, review, menu !== null && focused && !blocked && !dimmed)

  useEffect(() => {
    const node = layerRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setSize((current) =>
        current.width === entry.contentRect.width && current.height === entry.contentRect.height
          ? current
          : { width: entry.contentRect.width, height: entry.contentRect.height }
      )
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const sheet = layerRef.current?.parentElement?.parentElement
    if (!sheet) return
    const move = (event: PointerEvent) => {
      const point = pointIn(sheet, event)
      if (point) sendCursor({ page, ...point }, roomTool(tool))
    }
    const leave = () => sendCursor(null, roomTool(tool))
    sheet.addEventListener('pointermove', move)
    sheet.addEventListener('pointerleave', leave)
    return () => {
      sheet.removeEventListener('pointermove', move)
      sheet.removeEventListener('pointerleave', leave)
    }
  }, [page, sendCursor, tool])

  const older = !review.revisions.isCurrent
  const { documentId } = review
  const { marks, pins, ghosts } = useMemo(
    () => drawnPins(annotations, { page, documentId, selectedId, focus, findingFilter, older, focused }),
    [annotations, page, documentId, selectedId, focus, findingFilter, older, focused]
  )
  const { lensOn, changes } = review.revisionChanges
  const inLens = useMemo(() => {
    if (older || !lens || !lensOn || !changes) return null
    const reader = { me: selfUserId, canDecide: review.canAnnotate }
    return new Set([...touchedIds(annotations, changes), ...annotations.filter((annotation) => waitsOn(annotation, reader)).map((annotation) => annotation.id)])
  }, [older, lens, lensOn, changes, annotations, selfUserId, review.canAnnotate])
  const inFocus = useMemo(() => {
    if (!focused || older) return null
    return focusDots(focus) ? new Set(listed.map((annotation) => annotation.id)) : inLens
  }, [focused, older, focus, listed, inLens])
  const agentThinking = agent.asks.some((ask) => ask.status === 'thinking')
  const onPin = useCallback(
    (annotationId: string, byKeyboard: boolean) => {
      if (!focused) return
      if (onPinCovered && annotationId === selectedId) {
        onPinCovered()
        return
      }
      const opening = annotationId !== selectedId
      if (opening && byKeyboard) onPinByKeyboard?.()
      setDraft(null)
      select(opening ? annotationId : null)
    },
    [focused, onPinByKeyboard, onPinCovered, selectedId, setDraft, select]
  )

  const backToNavigate = (pointerType: string) => {
    if (pointerType === 'touch' || pointerType === 'pen') review.setTool('select')
  }
  const cancelPress = () => {
    const press = pressRef.current
    press.cancelled = true
    setDrag(null)
    sendDraft(null)
  }
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (tool === 'select' || event.button !== 0) return
    const press = pressRef.current
    press.pointers.add(event.pointerId)
    if (press.pointers.size > 1) {
      cancelPress()
      return
    }
    const point = pointIn(event.currentTarget, event)
    if (!point) return
    press.cancelled = false
    press.start = { ...point, clientX: event.clientX, clientY: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    review.select(null)
    setDrag({ x0: point.x, y0: point.y, x1: point.x, y1: point.y })
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || pressRef.current.cancelled) return
    const point = pointIn(event.currentTarget, event)
    if (!point) return
    setDrag({ ...drag, x1: point.x, y1: point.y })
    sendDraft({
      x: Math.min(drag.x0, point.x),
      y: Math.min(drag.y0, point.y),
      w: Math.abs(point.x - drag.x0),
      h: Math.abs(point.y - drag.y0),
    })
  }
  const place = (next: ReviewDraft) => {
    if (tool !== 'ask') {
      review.setDraft(next)
      if (next.shape === 'region') onRegionDrawn?.(regionAround(next))
    } else if (onAsk) onAsk(regionAround(next))
    else agent.compose(regionAround(next))
  }
  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const press = pressRef.current
    press.pointers.delete(event.pointerId)
    const start = press.start
    const cancelled = press.cancelled || event.type === 'pointercancel'
    if (press.pointers.size > 0) return
    press.start = null
    if (cancelled || !start) {
      press.cancelled = false
      return
    }
    if (tool === 'point' && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) <= POINT_SLOP) {
      setDrag(null)
      sendDraft(null)
      if (event.pointerType === 'touch') withoutMouseEventsAfterTap(event.currentTarget)
      review.setDraft({ page, shape: 'point', x: start.x, y: start.y, w: null, h: null })
      backToNavigate(event.pointerType)
      return
    }
    if (!drag) return
    const x = Math.min(drag.x0, drag.x1)
    const y = Math.min(drag.y0, drag.y1)
    const w = Math.round(Math.abs(drag.x1 - drag.x0) * 10_000) / 10_000
    const h = Math.round(Math.abs(drag.y1 - drag.y0) * 10_000) / 10_000
    setDrag(null)
    sendDraft(null)
    place(
      w < MIN_REGION || h < MIN_REGION
        ? { page, shape: 'point', x: drag.x0, y: drag.y0, w: null, h: null }
        : { page, shape: 'region', x, y, w, h }
    )
    backToNavigate(event.pointerType)
  }

  const selected = marks.find((annotation) => annotation.id === selectedId) ?? null
  const draftHere = draft?.page === page ? draft : null
  const asksHere = agent.asks.filter(
    (ask): ask is CanvasAsk & { region: NonNullable<CanvasAsk['region']> } =>
      !ask.replyInThread && ask.region?.page === page
  )
  const openAsk = focused ? (asksHere.find((ask) => ask.id === agent.openId) ?? null) : null
  const anchorOf = (place: { x: number; y: number; w: number | null; h?: number | null; points?: PagePoint[] | null }) => {
    if (!place.points?.length) return placeCard(place, size)
    const [x0, y0, x1, y1] = boxOfPoints(place.points)
    const [padX, padY] = size.width > 0 && size.height > 0 ? [LABEL_CLEARANCE_PX / size.width, LABEL_CLEARANCE_PX / 3 / size.height] : [0, 0]
    return placeCard({ x: x0 - padX, y: y0 - padY, w: x1 - x0 + 2 * padX, h: y1 - y0 + 2 * padY }, size)
  }
  const threadPlace = draftHere ?? selected
  const threadAnchor = threadPlace ? anchorOf(threadPlace) : null
  const askAnchor = openAsk ? anchorOf(openAsk.region) : null

  return (
    <div
      ref={layerRef}
      inert={dimmed || undefined}
      className={cn('pointer-events-none absolute inset-0 transition-opacity', dimmed && 'opacity-0')}
      data-dimmed={dimmed || undefined}
      data-testid={`review-layer-${page}`}
    >
      {/* The surface a tool works on. Over the text layer, so the click that
          sets a mark never starts a selection. */}
      {focused && tool !== 'select' && tool !== 'measure' && (
        <div
          data-testid="review-capture"
          aria-hidden
          data-zoom-tap="off"
          className="pointer-events-auto absolute inset-0 z-10 cursor-crosshair touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        />
      )}

      <PageMarks
        marks={ghosts}
        ghost
        tags={tags}
        quiet={quiet}
        inFocus={inFocus}
        unread={unread}
        focused={focused}
        selectedId={selectedId}
        covered={Boolean(onPinCovered)}
        hoveredId={hoveredId}
        selections={selections}
        onPin={onPin}
        onHover={hover}
      />
      <PageMarks
        marks={pins}
        tags={tags}
        quiet={quiet}
        inFocus={inFocus}
        unread={unread}
        focused={focused}
        selectedId={selectedId}
        covered={Boolean(onPinCovered)}
        hoveredId={hoveredId}
        selections={selections}
        readerId={selfUserId}
        canDecide={review.canAnnotate}
        size={size}
        onPin={onPin}
        onHover={hover}
      />

      {menu && menuSpot.spot && (
        <SheetMenu
          spot={menuSpot.spot}
          review={review}
          host={menu}
          size={size}
          onClose={() => menuSpot.setSpot(null)}
          onOpen={(annotationId) => onPin(annotationId, false)}
          onMeasureFrom={menuSpot.measureFrom}
        />
      )}
      {drag && (
        <span
          aria-hidden
          className="border-paper-ink absolute z-20 rounded-[3px] border-[1.5px] border-dashed"
          style={{
            ...box(Math.min(drag.x0, drag.x1), Math.min(drag.y0, drag.y1), Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)),
            backgroundColor: 'color-mix(in oklch, var(--paper-ink) 6%, transparent)',
          }}
        />
      )}

      {draftHere && (
        <>
          {draftHere.shape === 'region' && draftHere.w && draftHere.h && (
            <span
              aria-hidden
              data-testid="review-draft-region"
              className="border-paper-ink absolute z-20 rounded-[2px] border-2 mix-blend-multiply"
              style={{
                ...box(draftHere.x, draftHere.y, draftHere.w, draftHere.h),
                backgroundColor: 'color-mix(in oklch, var(--paper-ink) 6%, transparent)',
              }}
            />
          )}
          {draftHere.shape === 'point' && (
            <span className={cn('absolute z-20', COMMENT_PIN_ON_POINT)} style={at(draftHere.x, draftHere.y)}>
              <CommentPin as="span" color={selfUserId ? paperInk(selfUserId) : undefined} pending onPlan />
            </span>
          )}
        </>
      )}

      {asksHere.map((ask) => {
        const thinking = ask.status === 'thinking' || ask.status === 'composing'
        return (
          <div key={ask.id} className="contents">
            {/* The agent's ink, dashed: a question, not a mark. While the agent
                works a band of light travels across it. */}
            <span
              aria-hidden
              data-testid="agent-ask-box"
              data-status={ask.status}
              className={cn(
                'border-paper-ink absolute z-20 rounded-[3px] border-[1.5px] border-dashed',
                ask.status === 'thinking' && 'animate-skeleton-shimmer motion-reduce:animate-none'
              )}
              style={box(ask.region.x, ask.region.y, ask.region.w, ask.region.h)}
            />
            {ask.id !== openAsk?.id && focused && (
              <button data-attr="agent-ask-reopen"
                type="button"
                data-testid="agent-ask-reopen"
                aria-label={t('review.piloti.reopen')}
                title={t('review.piloti.reopen')}
                onClick={() => agent.open(ask.id)}
                className="pointer-events-auto absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:ring-2 focus-visible:ring-ring/60"
                style={at(ask.region.x + ask.region.w, ask.region.y)}
              >
                {/* On the page: paper ink, which the theme does not flip. */}
                <AgentGlyph size="xs" working={thinking} className="bg-paper-ink text-paper-ink-foreground" />
              </button>
            )}
          </div>
        )
      })}

      <AnimatePresence>
        {highlights.map((highlight) => (
          <motion.span
            key={highlight.key}
            data-testid="agent-highlight"
            aria-hidden
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionBase}
            className="border-paper-ink absolute z-20 rounded-[3px] border-2 border-dashed"
            style={{
              ...box(highlight.x, highlight.y, highlight.w, highlight.h),
              backgroundColor: 'color-mix(in oklch, var(--paper-ink) 5%, transparent)',
            }}
          >
            {highlight.label && (
              <span
                data-testid="agent-highlight-label"
                className={cn(
                  'bg-paper-ink text-paper-ink-foreground absolute right-0 max-w-56 truncate px-1.5 py-0.5 text-[11px] leading-4 font-medium',
                  tagFitsAbove(highlight.y, size.height) ? '-top-px -translate-y-full rounded-t-[3px]' : 'top-0 rounded-bl-[3px]'
                )}
              >
                {highlight.label}
              </span>
            )}
          </motion.span>
        ))}
      </AnimatePresence>

      <MeasureLayer review={review} page={page} focused={focused} size={size} blocked={blocked} />

      <PageCompany
        room={room}
        page={page}
        focused={focused}
        size={size}
        marks={marks}
        selfUserId={selfUserId}
        agentThinking={agentThinking}
      />

      {focused && aim && tool !== 'select' && tool !== 'measure' && !draft && (
        <KeyboardAim key={aim.key} page={page} tool={tool} startY={aim.y} onSet={place} />
      )}

      {openAsk && askAnchor && renderAsk && (
        <div className="pointer-events-auto absolute z-40" style={at(askAnchor.x, askAnchor.y)} data-placement={askAnchor.placement}>
          {renderAsk(openAsk, askAnchor)}
        </div>
      )}

      {!openAsk && focused && renderThread && threadAnchor && (
        <div
          className="pointer-events-auto absolute z-40"
          style={at(threadAnchor.x, threadAnchor.y)}
          data-placement={threadAnchor.placement}
        >
          {renderThread(threadAnchor)}
        </div>
      )}
    </div>
  )
}
