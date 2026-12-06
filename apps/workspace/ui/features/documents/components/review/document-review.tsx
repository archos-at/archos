'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { toast } from 'sonner'
import { identityInk } from '@/components/ui/avatar-identity'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { FloatingNote, FloatingToolbar } from '@/components/ui/floating-toolbar'
import { useMediaQuery } from '@/hooks/use-media-query'
import { PdfDocumentView } from '@/features/knowledge/components/pdf-document-view'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isMeasureShape } from '@/lib/annotations/measure-shapes'
import { isGhostMark, type AnnotationView } from '@/lib/annotations/types'
import { sameValue } from '@/lib/utils/same-value'
import type { DocumentReview as ReviewState, ReviewTool } from '../../hooks/use-document-review'
import { useRoomSelector, type RoomPeerState } from '../../hooks/use-document-room'
import { askRegionOf } from '../../hooks/use-canvas-ask'
import { CursorChat } from './cursor-chat'
import { keepTrigger, restoreFocus } from './focus-return'
import { AgentAnswerCard } from './agent-answer-card'
import { ReviewPageLayer } from './review-page-layer'
import { ReviewPanel, type OpenMark } from './review-panel'
import { useReviewList } from './review-list'
import { ReviewAnnouncer } from './review-announcer'
import { exportMenuFor } from './review-export-menu'
import { SheetMoreMenu } from './document-review/sheet-more-menu'
import type { ProtocolFilingTarget } from '../../lib/protocol-filing'
import { useCheckFixed } from './check-fixed'
import { PlanCheckAction } from './plan-check-action'
import type { PlanCheckFile } from '@/features/plan-checks'
import { ReviewToaster, reviewToast } from './review-toaster'
import type { ReviewSpot } from '../../lib/open-review'
import { ReviewStageContext, STAGE_FOOT, STAGE_HEAD, type StageBounds } from './review-stage'
import { DraftCard, ThreadCard, toggleDelegation, type CardPlacement } from './thread-card'
import { rememberToolsIntro, toolsIntroSeen } from '../../lib/review-tools-intro'
import { toolOffered } from '../../lib/offered-tools'
import { walkPosition } from '../../lib/proposal-walk'
import { pageOf } from '../../lib/review-peers'
import { typing } from '../../lib/typing-target'
import { documentReviewOf } from '../../lib/document-review-ask'
import { ReviewHeader } from './document-review/review-header'
import { ReviewCardSheet } from './document-review/review-card-sheet'
import { ReviewListSheet } from './document-review/review-list-sheet'
import { Elsewhere } from './document-review/elsewhere'
import { ReviewTools } from './document-review/review-tools'
import { useItemActions } from './document-review/item-actions'
import { useMeetingInReview } from './document-review/meeting-in-review'
import { useRevisionsInReview } from './document-review/revisions-in-review'
import { useCopyLink } from './document-review/copy-link'
import type { SheetMenuHost } from './review-page-layer/sheet-menu'
import { useRoundControls } from './document-review/round-controls'
import { MeasureStack } from './measure/measure-stack'
import { ScaleControl } from './measure/scale-control'
import { CalibrationPageLayer } from './calibration-page-layer'
import { useReviewCalibration } from '../../hooks/use-review-calibration'
import { pageWideRatio } from '../../lib/sheet-snap'
import { measureKey, tapeInHand } from './measure/measure-keys'
import { useRoomScheduleCheck } from '../../hooks/use-room-schedule-check'
import type { Finding } from '../../lib/room-schedule-findings'
import { RoomSchedulePanel, panelShown } from './room-schedule/room-schedule-panel'
import { SchedulePicker } from './room-schedule/schedule-picker'
import { StampHighlight } from './room-schedule/stamp-highlight'
import { roomCentreY } from '../../lib/detected-rooms'
import { DetectedRoomsPanel } from './measure/detected-rooms-panel'
import { useSheetScreen } from './sheet/use-sheet-screen'

export { TOOLS_INTRO_KEY, toolsIntroSeen } from '../../lib/review-tools-intro'
export { walkPosition } from '../../lib/proposal-walk'
export { people, peerSide, roomCompanyOf } from '../../lib/review-peers'
export type { PeerSide, RoomCompany } from '../../lib/review-peers'
export { useRoomCompany } from '../../hooks/use-room-company'
export { Presence } from './document-review/presence'

const DOCKED_CARDS = '(max-width: 639px), (pointer: coarse) and (max-height: 500px)'

export function DocumentReviewMode({
  open,
  onOpenChange,
  review,
  documentName,
  revisionLabel,
  canPickAssignee,
  focusRequest,
  popoutHref = null,
  initialTool,
  onPage,
  protocolFiling = null,
  planCheck = null,
  projectId = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  review: ReviewState
  documentName: string
  revisionLabel?: string | null
  canPickAssignee: boolean
  focusRequest?: { annotationId: string; key: number } | { spot: ReviewSpot; key: number } | null
  popoutHref?: string | null
  initialTool?: ReviewTool | 'count'
  onPage?: (page: number) => void
  protocolFiling?: ProtocolFilingTarget | null
  /** The file as a plan check starts from it; null where no check can be made (outside a project). */
  planCheck?: { projectId: string; file: PlanCheckFile } | null
  projectId?: string | null
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const calibration = useReviewCalibration(review, { eager: review.tape.available })
  const { refresh } = review.tape
  useEffect(() => {
    refresh()
  }, [calibration.calibrations, refresh])
  const [focus, setFocus] = useState<{ page: number; x?: number; y: number; key: string; instant?: boolean; anchor?: number } | null>(null)
  const [following, setFollowing] = useState<string | null>(null)
  const { annotations, select, setTool, tool, selectedId, draft, setDraft, room, piloti: agent } = review
  const [viewPage, setViewPage] = useState<number | null>(null)
  const viewAt = useRef<{ page: number; y: number } | null>(null)
  const { sendViewport } = room
  const onViewport = useCallback(
    (viewport: { page: number; y: number }) => {
      if (viewAt.current?.page !== viewport.page) onPage?.(viewport.page)
      viewAt.current = viewport
      setViewPage(viewport.page)
      sendViewport(viewport)
    },
    [sendViewport, onPage]
  )
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const touch = useMediaQuery('(pointer: coarse)')
  const foot = touch ? STAGE_FOOT.touch : STAGE_FOOT.pointer
  const stage = useCallback<StageBounds>(() => {
    const box = canvasRef.current?.getBoundingClientRect()
    return box ? { top: box.top + STAGE_HEAD, bottom: box.bottom - foot } : null
  }, [foot])
  const [chat, setChat] = useState<{ from: { x: number; y: number } | null } | null>(null)
  const lastPointer = useRef<{ x: number; y: number } | null>(null)
  const openChat = useCallback((atPointer: boolean) => setChat({ from: atPointer ? lastPointer.current : null }), [])
  const jumpTo = useCallback((state: RoomPeerState) => {
    const page = pageOf(state)
    if (page === null) return
    setFollowing(null)
    const y = state.viewport?.page === page ? state.viewport.y : (state.cursor?.y ?? 0)
    setFocus({ page, y, key: `jump:${state.peer.peerId}:${Date.now()}` })
  }, [])
  const openAsk = agent.asks.find((ask) => ask.id === agent.openId) ?? null
  const roomCheck = useRoomScheduleCheck({ projectId: projectId ?? '', documentId: review.documentId })
  const stampShown = roomCheck.items.find((item) => item.key === roomCheck.activeKey) ?? null
  const { setActiveKey } = roomCheck
  const showStamp = useCallback((finding: Finding) => {
    setActiveKey(finding.key)
    if (finding.plan) setFocus({ page: finding.plan.page, y: finding.plan.box[1] + finding.plan.box[3] / 2, key: `stamp:${finding.key}:${Date.now()}` })
  }, [setActiveKey])
  const list = useReviewList(review)
  const { beside: listBeside, sheetOpen: listOpen, setSheetOpen: setListOpen } = list
  const docked = useMediaQuery(DOCKED_CARDS)
  const sheet = useSheetScreen({ review, agent, open, page: viewPage ?? 1, documentName, projectId, planCheck, roomCheck, docked, onShow: (page, [x, y]) => setFocus({ page, x, y, anchor: docked ? 0.25 : 0.5, key: `count:${Date.now()}` }) })

  const [intro, setIntro] = useState(false)
  useEffect(() => {
    if (open && !touch && !toolsIntroSeen() && !sheet.drawing) setIntro(true)
  }, [open, touch, sheet.drawing])
  const foldIntro = useCallback(() => {
    setIntro(false)
    rememberToolsIntro()
  }, [])
  useEffect(() => {
    if (intro && ((draft && !draft.points) || openAsk)) foldIntro()
  }, [intro, draft, openAsk, foldIntro])

  const { watchMarksSetNews } = review
  useEffect(() => (open ? watchMarksSetNews() : undefined), [open, watchMarksSetNews])

  const armed = useRef(false)
  useEffect(() => {
    if (!open) {
      armed.current = false
      return
    }
    if (armed.current || !initialTool || (initialTool === 'count' ? !sheet.drawing : !toolOffered(initialTool, review))) return
    armed.current = true
    if (initialTool === 'count') sheet.startCount()
    else setTool(initialTool)
  }, [open, initialTool, review, setTool, sheet])

  const bring = useCallback(
    (annotation: AnnotationView) => {
      setFollowing(null)
      setDraft(null)
      select(annotation.id)
      if (annotation.onCurrentRevision || isGhostMark(annotation, review.documentId)) {
        setFocus({ page: annotation.page, y: annotation.y + (annotation.h ?? 0) / 2, key: `${annotation.id}:${Date.now()}` })
      }
    },
    [select, setDraft, review.documentId]
  )

  const cardTrigger = useRef<HTMLElement | null>(null)
  const [cardFocusAsked, setCardFocusAsked] = useState(0)
  const cardFocusAnswered = useRef(0)
  const focusNextCard = useCallback(() => {
    cardTrigger.current = keepTrigger(cardTrigger.current)
    setCardFocusAsked((asked) => asked + 1)
  }, [])
  const cardInHand = openAsk?.id ?? (draft ? 'draft' : selectedId)
  useEffect(() => {
    if (cardFocusAsked !== cardFocusAnswered.current) {
      cardFocusAnswered.current = cardFocusAsked
      if (!cardInHand) return
      const frame = requestAnimationFrame(() => {
        const card = document.querySelector<HTMLElement>('[data-review-card]')
        if (card && !card.contains(document.activeElement)) card.focus({ preventScroll: true })
      })
      return () => cancelAnimationFrame(frame)
    }
    const trigger = cardTrigger.current
    if (cardInHand || !trigger) return
    cardTrigger.current = null
    const frame = requestAnimationFrame(() => restoreFocus(trigger))
    return () => cancelAnimationFrame(frame)
  }, [cardInHand, cardFocusAsked])

  const [aim, setAim] = useState<{ page: number; y: number; key: number } | null>(null)
  const aimTrigger = useRef<HTMLElement | null>(null)
  const startAim = useCallback(() => {
    aimTrigger.current = keepTrigger(aimTrigger.current)
    const at = viewAt.current
    setAim({ page: at?.page ?? viewPage ?? 1, y: at?.y ?? 0.5, key: Date.now() })
  }, [viewPage])
  useEffect(() => {
    if (tool !== 'select' || !aim) return
    setAim(null)
    const trigger = aimTrigger.current
    aimTrigger.current = null
    if (!trigger) return
    const frame = requestAnimationFrame(() => restoreFocus(trigger))
    return () => cancelAnimationFrame(frame)
  }, [tool, aim])

  const [walking, setWalking] = useState<string | null>(null)
  const walkProposals = useCallback(() => {
    const next = review.step(1, 'proposed')
    setWalking(next?.id ?? null)
    if (next) bring(next)
  }, [review, bring])
  useEffect(() => {
    if (!walking) return
    if (selectedId !== walking) {
      setWalking(null)
      return
    }
    const current = annotations.find((annotation) => annotation.id === walking)
    if (current?.status === 'proposed') return
    const next = review.step(1, 'proposed')
    setWalking(next?.id ?? null)
    if (next) bring(next)
  }, [walking, selectedId, annotations, review, bring])
  const walk = walking ? walkPosition(annotations, walking) : null
  const openFromList = useCallback<OpenMark>(
    (annotation, byKeyboard) => {
      if (byKeyboard) focusNextCard()
      bring(annotation)
    },
    [bring, focusNextCard]
  )
  const meeting = useMeetingInReview(review, { projectId, open: openFromList })
  const revisions = useRevisionsInReview(review, { drawing: sheet.drawing, name: documentName, page: viewPage ?? 1, open: openFromList, minutesOf: meeting.minutesOf })

  const handled = useRef<number | null>(null)
  useEffect(() => {
    if (!open || !focusRequest || handled.current === focusRequest.key) return
    if ('spot' in focusRequest) {
      handled.current = focusRequest.key
      return setFocus({ page: focusRequest.spot.page, x: focusRequest.spot.x, y: focusRequest.spot.y, key: `spot:${focusRequest.key}` })
    }
    const target = annotations.find((annotation) => annotation.id === focusRequest.annotationId)
    if (!target) return
    handled.current = focusRequest.key
    bring(target)
  }, [open, focusRequest, annotations, bring])

  const followed = useRoomSelector(
    room,
    useCallback(
      (peers: readonly RoomPeerState[]) => {
        const state = following ? peers.find((peer) => peer.peer.peerId === following) : undefined
        return state
          ? { peerId: state.peer.peerId, userId: state.peer.userId, name: state.peer.name, viewport: state.viewport }
          : null
      },
      [following]
    ),
    sameValue
  )
  useEffect(() => {
    if (!following) return
    if (!followed) {
      setFollowing(null)
      return
    }
    if (!followed.viewport) return
    setFocus({
      page: followed.viewport.page,
      y: followed.viewport.y,
      key: `follow:${followed.viewport.page}:${followed.viewport.y.toFixed(3)}`,
      instant: true,
    })
  }, [following, followed])

  const { notice, dismissNotice } = review
  useEffect(() => {
    if (notice !== 'conflict') return
    toast.info(t('review.conflict'), reviewToast())
    dismissNotice()
  }, [notice, dismissNotice, t])

  const close = useCallback(() => {
    setFollowing(null)
    setDraft(null)
    setTool('select')
    onOpenChange(false)
  }, [onOpenChange, setDraft, setTool])

  const earlier = annotations.find((annotation) => annotation.id === selectedId && !annotation.onCurrentRevision) ?? null
  const selected = annotations.find((annotation) => annotation.id === selectedId) ?? null
  const dockedAsk = openAsk && openAsk.region && !openAsk.replyInThread ? openAsk : null
  const dockOpen = docked && Boolean(dockedAsk || draft || selected)
  const closeCard = useCallback(() => {
    if (dockedAsk) {
      if (dockedAsk.status === 'thinking') agent.open(null)
      else agent.dismiss(dockedAsk.id)
    } else if (draft?.points && isMeasureShape(draft.shape)) {
      const kept = { page: draft.page, shape: draft.shape, points: draft.points }
      setDraft(null)
      toast(
        t('review.measure.discarded'),
        reviewToast({
          duration: 10_000,
          action: { label: t('review.measure.restore'), onClick: () => review.tape.again(kept) },
        })
      )
    } else if (draft) setDraft(null)
    else select(null)
  }, [dockedAsk, agent, draft, setDraft, select, t, review.tape])

  const stepBack = (event: KeyboardEvent) => {
    event.preventDefault()
    if (calibration.setting) {
      calibration.back()
      return
    }
    if (typing(event.target) && !draft && !openAsk) return
    if (!openAsk && !draft && sheet.stepBack()) return
    if (openAsk) agent.open(null)
    else if (draft) setDraft(null)
    else if (following) setFollowing(null)
    else if (tapeInHand(review)) review.tape.clear()
    else if (tool === 'measure' && selectedId) select(null)
    else if (tool !== 'select') setTool('select')
    else if (selectedId) select(null)
    else if (panelShown(roomCheck)) roomCheck.close()
    else close()
  }

  const items = useItemActions(review)
  const round = useRoundControls({ review, annotations, active: open && !touch, subtitle: [documentName, revisionLabel].filter(Boolean).join(' · ') })
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
    if (listOpen || dockOpen) return
    if (event.key === 'Escape' || typing(event.target)) return
    const key = event.key.toLowerCase()
    if (measureKey(key, review)) event.preventDefault()
    else if (event.key === '?') round.toggleKey()
    else if (key === '/') openChat(true)
    else if (key === 'v') setTool('select')
    else if ((key === 'c' || key === 'r') && review.canAnnotate) {
      setTool(key === 'c' ? 'point' : 'region')
      startAim()
    } else if ((key === 'p' || key === 'a') && agent.available) {
      setTool('ask')
      startAim()
    } else if ((key === 'j' || key === 'k') && meeting.walking) {
      meeting.stepByKey(key)
    } else if (key === 'j' && walk) {
      focusNextCard()
      walkProposals()
    } else if (key === 'j' || key === 'k') {
      const next = review.step(key === 'j' ? 1 : -1)
      if (next) {
        focusNextCard()
        bring(next)
      }
    } else if ((key === 'e' || key === 'backspace' || key === 'delete') && selectedId) {
      const current = annotations.find((annotation) => annotation.id === selectedId)
      if (!current || !(key === 'e' ? items.takeStep(current) : items.remove(current))) return
    } else return
    event.preventDefault()
  }
  const onKeyRef = useRef(onKey)
  useEffect(() => {
    onKeyRef.current = onKey
  })
  useEffect(() => {
    if (!open) return
    const listener = (event: KeyboardEvent) => onKeyRef.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [open])

  const { copyText, copyLink } = useCopyLink({ popoutHref, documentId: review.documentId })
  const menuHost: SheetMenuHost = {
    items,
    copyLink,
    spotAt: sheet.spotAt,
    agent: {
      ask: agent.available ? (place) => agent.compose(askRegionOf(place)) : null,
      delegate: review.agentWakes ? (annotation) => toggleDelegation(review, annotation) : null,
    },
  }
  const popout = useCallback(() => {
    if (popoutHref) window.open(popoutHref, '_blank', 'popup,width=1440,height=900')
  }, [popoutHref])

  const followedState = followed

  const threadCard = (placement: CardPlacement) => {
    if (draft)
      return (
        <DraftCard
          review={review}
          draft={draft}
          placement={placement}
          canPickAssignee={canPickAssignee}
          onSetScale={calibration.beginSetting}
        />
      )
    if (!selected) return null
    return (
      <ThreadCard
        key={selected.id}
        review={review}
        annotation={selected}
        placement={placement}
        canPickAssignee={canPickAssignee}
        onCopyLink={copyLink}
        walk={walk && walking === selected.id ? { ...walk, onNext: walkProposals } : null}
        meetingBlock={meeting.cardBlock(selected)}
      />
    )
  }

  const toolHint =
    tool !== 'select' && tool !== 'measure' && !draft && !openAsk
      ? aim
        ? t(`review.aim.hint.${tool}`)
        : t(`review.${touch ? 'toolHintTouch' : 'toolHint'}.${tool}`)
      : null

  const toolsPalette = (variant: 'icons' | 'intro' | 'touch') => (
    <ReviewTools
      review={review}
      chatOpen={sheet.drawing ? review.tool === 'ask' : chat !== null}
      onChat={sheet.drawing ? () => review.setTool(review.tool === 'ask' ? 'select' : 'ask') : () => openChat(false)}
      variant={variant}
      onFold={foldIntro}
      onAim={startAim}
    />
  )
  const exportMenu = exportMenuFor(annotations, review.documentId, protocolFiling && review.canAnnotate ? { target: protocolFiling, documentName } : null)
  const checkFixed = useCheckFixed(review, { documentName, revisionLabel: revisionLabel ?? null })

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={stepBack}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="bg-background inset-0 top-0 left-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:max-w-none"
        data-testid="document-review"
      >
        <ReviewHeader
          review={review}
          documentName={documentName}
          revisionLabel={revisionLabel}
          close={close}
          following={following}
          setFollowing={setFollowing}
          popoutHref={popoutHref}
          popout={popout}
          copyText={copyText}
          list={list}
          exportMenu={exportMenu}
          sheet={sheet.drawing}
          sheetMore={
            <SheetMoreMenu
              review={review}
              agent={agent}
              sheet={sheet}
              agentOffered={agent.available && review.canAnnotate}
              exportMenu={exportMenuFor(annotations, review.documentId, protocolFiling && review.canAnnotate ? { target: protocolFiling, documentName } : null, { inMenu: true })}
              popoutHref={popoutHref}
              popout={popout}
              copyText={copyText}
            />
          }
          planCheckAction={planCheck && !sheet.drawing ? <PlanCheckAction projectId={planCheck.projectId} file={planCheck.file} /> : null}
          walkProposals={walkProposals}
          agentOffered={agent.available && review.canAnnotate && (!sheet.drawing || documentReviewOf(agent.asks) !== null)}
          onRoomSchedule={projectId && !sheet.drawing ? roomCheck.open : undefined}
          onInvite={revisions.current ? round.onInvite : undefined}
          meeting={meeting.header}
          revisionMenu={revisions.menu}
          changesControl={revisions.changes}
        />
        {round.dialog}
        {meeting.dialog}
        {items.dialog}

        <ReviewStageContext.Provider value={stage}>
          <div className="relative flex min-h-0 flex-1">
            <div
              ref={canvasRef}
              className="relative min-w-0 flex-1"
              data-testid="review-canvas"
              onWheelCapture={() => following && setFollowing(null)}
              onPointerDownCapture={() => following && setFollowing(null)}
              onPointerMove={(event) => {
                lastPointer.current = { x: event.clientX, y: event.clientY }
              }}
            >
              {/* What sits at the top of the canvas, one under the other: whom the
                  view follows, who is out of view above, what the tool in hand does. */}
              <div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex flex-col items-center gap-1.5">
                {followedState && (
                  <span
                    className="rounded-full px-3 py-1 text-xs font-medium text-background shadow-md"
                    style={{ backgroundColor: identityInk(followedState.userId) }}
                    role="status"
                  >
                    {t('review.following', { name: followedState.name })}
                  </span>
                )}
                {revisions.top}
                <Elsewhere review={review} page={viewPage ?? 1} edge="above" canvas={canvasRef} onJump={jumpTo} />
                <MeasureStack
                  review={review}
                  page={viewPage ?? 1}
                  touch={touch}
                  scale={<ScaleControl calibration={calibration} page={viewPage ?? 1} estimatedRatio={pageWideRatio(review.tape.scaleOf(viewPage ?? 1))} />}
                  onSetScale={calibration.beginSetting}
                  onShow={(page, shown) => {
                    setFollowing(null)
                    setFocus({ page, y: roomCentreY(shown), key: `room:${Date.now()}` })
                  }}
                  settingScale={calibration.setting}
                />
                {toolHint && (
                  <FloatingNote role={aim ? undefined : 'status'} aria-hidden={aim ? true : undefined} data-testid="review-tool-hint">
                    {toolHint}
                  </FloatingNote>
                )}
              </div>
              <Elsewhere review={review} page={viewPage ?? 1} edge="below" canvas={canvasRef} onJump={jumpTo} />
              {earlier && !openAsk && !draft && !docked && (
                <div className="absolute top-4 left-1/2 z-40 -translate-x-1/2" data-testid="review-earlier-thread">
                  {threadCard('detached')}
                </div>
              )}
              {chat && (
                <CursorChat
                  userId={room.self?.userId ?? null}
                  from={chat.from}
                  bounds={() => canvasRef.current?.getBoundingClientRect() ?? null}
                  foot={foot}
                  onChat={room.sendChat}
                  onClose={() => setChat(null)}
                />
              )}
              {followedState && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 z-30 border-[3px]"
                  style={{ borderColor: identityInk(followedState.userId) }}
                />
              )}
              {touch && (
                <FloatingToolbar className="pointer-events-auto absolute bottom-[4.75rem] left-1/2 z-30 -translate-x-1/2">
                  {meeting.bar ?? toolsPalette('touch')}
                </FloatingToolbar>
              )}
              <PdfDocumentView
                src={revisions.src}
                stageCorner={revisions.corner}
                title={documentName}
                focus={focus}
                onViewport={onViewport}
                toolbarLead={touch ? undefined : (meeting.bar ?? (sheet.drawing ? toolsPalette('icons') : round.withKey(toolsPalette(intro ? 'intro' : 'icons'))))}
                toolbarLeadFirst={sheet.drawing}
                controls={sheet.drawing ? 'compact' : 'full'}
                toolbarZoomLead={sheet.drawing && !touch ? <ScaleControl chip calibration={calibration} page={viewPage ?? 1} estimatedRatio={pageWideRatio(review.tape.scaleOf(viewPage ?? 1))} /> : undefined}
                toolbarTrail={sheet.drawing && !touch && !meeting.bar ? round.keyButton : undefined}
                pageOverlay={(page) => (
                  <>
                  {revisions.underlay(page)}
                  <CalibrationPageLayer page={page} calibration={calibration} />
                  {sheet.pageLayer(page)}
                  <StampHighlight page={page} documentId={review.documentId} finding={stampShown} />
                  <ReviewPageLayer
                    page={page}
                    dimmed={sheet.counting}
                    review={review}
                    blocked={calibration.setting}
                    focused
                    onPinByKeyboard={focusNextCard}
                    menu={menuHost}
                    aim={aim && aim.page === page ? aim : null}
                    renderAsk={
                      docked ? undefined : (ask, { placement }) => <AgentAnswerCard key={ask.id} review={review} ask={ask} placement={placement} />
                    }
                    renderThread={
                      docked
                        ? undefined
                        : ({ placement }) => (draft && draft.page !== page ? null : threadCard(placement))
                    }
                  />
                  </>
                )}
                className="size-full"
              />
              {sheet.card}
              <ReviewToaster foot={foot} />
            </div>
            {panelShown(roomCheck) && <RoomSchedulePanel check={roomCheck} review={review} onShow={showStamp} />}
            {sheet.roomsLayer && !panelShown(roomCheck) && (
              <DetectedRoomsPanel column rooms={review.rooms} onClose={() => sheet.setRoomsLayer(false)} onShow={(page, shown) => setFocus({ page, y: roomCentreY(shown), key: `room:${Date.now()}` })} />
            )}
            <div hidden={!list.columnOpen || panelShown(roomCheck) || sheet.roomsLayer} className="flex shrink-0" data-testid="review-list-column">
              {revisions.panel?.('rail') ?? <ReviewPanel review={review} onOpen={openFromList} onWalkProposals={walkProposals} onCheckFixed={checkFixed} meeting={meeting.panel} />}
            </div>
          </div>
        </ReviewStageContext.Provider>
        {docked && (
          <ReviewCardSheet
            review={review}
            documentName={documentName}
            dockOpen={dockOpen}
            closeCard={closeCard}
            dockedAsk={dockedAsk}
            threadCard={threadCard}
          />
        )}
        {!listBeside && (
          <ReviewListSheet
            review={review}
            documentName={documentName}
            listOpen={listOpen}
            setListOpen={setListOpen}
            exportMenu={exportMenu}
            openFromList={openFromList}
            walkProposals={walkProposals}
            checkFixed={checkFixed}
            older={revisions.panel}
          />
        )}
        <ReviewAnnouncer review={review} />
        {projectId && <SchedulePicker check={roomCheck} />}
        {sheet.overlays}
      </DialogContent>
    </Dialog>
  )
}
