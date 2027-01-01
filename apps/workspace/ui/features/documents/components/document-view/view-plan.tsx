import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import Image from 'next/image'
import { Download, RotateCcw, X } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { capturePosthog } from '@/lib/analytics/posthog'
import { documentFileUrl, documentViewUrl } from '@/lib/documents/urls'
import { isOptimizerEligible } from '@/lib/images/optimizable'
import { cn } from '@/lib/utils'
import { LazyHtmlView as HtmlView } from '@/features/html-views/lazy'
import { PageAhead, PdfDocumentView } from '@/features/knowledge'
import { BcfFileActions } from '@/features/bim'
import { PageDocument, type PageDiscussion } from '../../pages'
import { EVIDENCE_INK } from '@/shared/cards/look'
import { isBcfFilename } from '@/lib/bim/types'
import { isDrawingOriginal, isFiledUnread } from '@/shared/config/project-formats'
import type { RoomView } from '@/lib/document-rooms/wire'
import { dropFileSubject } from '../../lib/open-file-peek'
import { PlanCardSheet, PlanMeasure, PlanPageLayer, type PlanLayerProps } from './plan-layer'
import { offersWords } from './plan-tools'
import { TouchHint } from './plan-hint'
import { PlaceOffView } from './place-off-view'
import { DrawingsLayer } from '../../plan-drawings/drawings-layer'
import { DrawingStage } from '../../plan-drawings/drawing-stage'
import { DrawingsSwitch } from '../../plan-drawings/drawings-switch'
import { PlanRail, PlanToolRow, toolsAtFoot } from './plan-rail'
import { useSheetMenuHost } from './use-sheet-menu-host'
import { DeskMenu, type DeskSpot } from './desk-menu'
import { ChangeMarks, markPins } from './change-marks'
import { PlanComparisonLayer, PlanComparisonLine, PlanComparisonSteps } from './plan-comparison'
import { receiveSheet, useIsSheetInTheAir, useIsSheetOnItsWay } from '../../sheet-flight'
import { IndexChip } from './index-chip'
import { FileNameIndexNote } from '@/features/documents/file-name-index-note'
import { indexCodeOf } from '../file-list-columns'
import { hasUnconfirmedNewer } from '../revision-badge'
import { LinkQuestionLine } from './link-question-line'
import { PlanRoomSheet, PlanRoomsLayer } from './plan-rooms'
import { useMarkAboveSheet } from './mark-above-sheet'
import { useExtentsFit, usePlanStage, useStageFoot } from './stage-fit'
import { ReviewStageContext } from '../review/review-stage'
import { RoomsScaleLine, ScaleSuggestion, scaleCheck } from './rooms-scale'
import { PageMock } from './page-mock'
import { FileTextPage } from '../file-text-page'
import { PassagePill } from './passage-pill'
import { PassageMenu } from './passage-menu'
import { PassageMarksLayer } from './passage-marks-layer'
import { CitedWords } from './cited-words'
import { ModelView } from './ifc-viewers'
import type { DocumentViewState } from './use-document-view-state'
import { useReturnToPlace } from '../../hooks/use-page-trail'
import { holds, looking } from '../../lib/file-view-machine'
import type { ViewMeeting } from './view-round'

const CITED_PLACE_TINT = EVIDENCE_INK
const NO_ROOMS: readonly RoomView[] = []

export function ViewPlan({ state, meeting, fileMenu }: { state: DocumentViewState; meeting: ViewMeeting; fileMenu: readonly ActionMenuEntry[] }): JSX.Element {
  const { isLoading, pagesInWell, previewUrl, surface, wellRef } = state
  const isModel = surface.kind === 'model'
  const fillsWell = isModel || pagesInWell
  const [well, setWell] = useState<HTMLDivElement | null>(null)
  const awaitsSheet = useIsSheetOnItsWay(state.file.id)
  const hasLifted = useIsSheetInTheAir(state.file.id)
  const holdWell = useCallback(
    (node: HTMLDivElement | null) => {
      wellRef(node)
      setWell(node)
    },
    [wellRef]
  )
  return (
    <div
      ref={holdWell}
      data-testid="file-preview-well"
      data-sheet-stage={state.file.id}
      tabIndex={0}
      className={cn(
        hasLifted && '[&_[data-page-keys]]:opacity-0',
        (awaitsSheet || hasLifted) && '[&_[data-page-ahead]]:invisible',
        hasLifted && !awaitsSheet && '[&_[data-page-keys]]:duration-quick [&_[data-page-keys]]:transition-opacity [&_[data-page-keys]]:ease-out',
        'bg-desk focus-visible:ring-ring/60 relative flex min-h-0 min-w-0 flex-1 justify-center focus-visible:ring-2 focus-visible:ring-inset',
        fillsWell
          ? 'overflow-hidden'
          : 'overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] [&>*]:my-auto',
      )}
    >
      {awaitsSheet && isLoading ? null : isModel ? (
        <ModelView model={state.model} narrow={state.layout.width === 'narrow'} />
      ) : (
        <PlanContent
          state={state}
          meeting={meeting}
          fileMenu={fileMenu}
          well={well}
          loading={isLoading}
          shown={Boolean(previewUrl)}
        />
      )}
    </div>
  )
}

function PlanContent({
  state,
  meeting,
  fileMenu,
  well,
  loading,
  shown,
}: {
  state: DocumentViewState
  meeting: ViewMeeting
  fileMenu: readonly ActionMenuEntry[]
  well: HTMLElement | null
  loading: boolean
  shown: boolean
}): JSX.Element {
  const { actions, file, previewText, surface, t } = state
  const bcfProject = isBcfFilename(file.filename) && state.showModels && state.scope !== 'officeShelf' ? state.projectId : null
  if (bcfProject) {
    return (
      <PageMock
        kind={state.kind}
        action={
          <BcfFileActions
            projectId={bcfProject}
            documentId={file.id}
            onDownload={() => void actions.download()}
            downloading={actions.isDownloading}
          />
        }
      />
    )
  }
  if (surface.kind === 'web') {
    return (
      <div
        className="bg-sheet h-full min-h-[320px] w-full max-w-[960px] overflow-hidden rounded-surface shadow-md"
        data-testid="file-preview-html"
      >
        <HtmlView key={file.id} title={actions.name} source={{ src: documentViewUrl(file.id) }} trust="foreign" layout="fill" />
      </div>
    )
  }
  if (state.opensAsPage) return <PlanPage state={state} well={well} />
  if (loading) {
    if (surface.kind === 'pages' && !surface.converted) return <PageAhead bleed={state.layout.device === 'phone'} />
    return <PageMock skeleton caption={surface.kind === 'pages' ? t('preview.renditionPending') : undefined} />
  }
  if (previewText) return <PlanText state={state} fileMenu={fileMenu} />
  if (shown) return state.pagesInWell ? <PlanPages state={state} meeting={meeting} well={well} fileMenu={fileMenu} /> : <PlanPicture state={state} />
  return <PlanUnavailable state={state} />
}

function PlanPage({ state, well }: { state: DocumentViewState; well: HTMLElement | null }): JSX.Element {
  const { askPassage, cited, file, markLinkBase, passageMarks } = state
  useReturnToPlace(well, file.id)
  const discussion = useMemo(
    (): PageDiscussion => ({ marks: passageMarks, markLinkBase, onAsk: askPassage, cited }),
    [askPassage, cited, markLinkBase, passageMarks]
  )
  return <PageDocument key={file.id} documentId={file.id} discussion={discussion} openDocument={state.openLinked} onAbsent={state.showAsText} />
}

function PlanText({ state, fileMenu }: { state: DocumentViewState; fileMenu: readonly ActionMenuEntry[] }): JSX.Element | null {
  const { cited, file, passageMarks, previewText, t } = state
  const sourceRef = useRef<HTMLDivElement | null>(null)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  if (!previewText) return null
  return (
    <div ref={setFrame} className="relative h-fit w-full max-w-[720px]" data-testid="passage-frame">
      {cited && <CitedWords cited={cited} sourceRef={sourceRef} />}
      <FileTextPage
        text={previewText.text}
        truncated={previewText.truncated}
        contentType={file.contentType}
        truncatedLabel={t('preview.textTruncated')}
        passageSource={file.id}
        sourceRef={sourceRef}
      />
      {passageMarks && <PassageMarksLayer marks={passageMarks} sourceRef={sourceRef} linkBase={state.markLinkBase} />}
      <PassagePill documentId={file.id} onAsk={state.askPassage} onMark={passageMarks?.mark ?? null} container={frame} />
      <PassageMenu container={frame} documentId={file.id} view={state.fileView.state} onAsk={state.askPassage} onMark={passageMarks?.mark ?? null} file={fileMenu} />
    </div>
  )
}

function PlanPages({ state, meeting, well, fileMenu }: { state: DocumentViewState; meeting: ViewMeeting; well: HTMLElement | null; fileMenu: readonly ActionMenuEntry[] }): JSX.Element {
  const { actions, calibration, changes, drawings, file, fileView, linkedLocus, opensAt, plan, review, rooms, reportedPage, sentTo, shownFinding, shownPage, viewPage, viewerTarget } = state
  const { see } = rooms
  useEffect(() => {
    if (reportedPage !== null) see(reportedPage)
  }, [see, reportedPage])
  const { setDetailsOpen } = state
  const { close: closeChanges } = changes
  const uncover = useCallback(() => {
    setDetailsOpen(false)
    closeChanges()
  }, [closeChanges, setDetailsOpen])
  const marks: PlanLayerProps = {
    review,
    documentName: actions.name,
    canPickAssignee: state.canCollaborate,
    linkBase: state.markLinkBase,
    cardsBeside: state.layout.width === 'wide',
    covered: (state.detailsOpen || changes.open) && state.layout.width !== 'wide',
    uncover,
    meetingBlock: meeting.cardBlock,
    frame: state.frame,
    answer: state.answer,
    quiet: state.answer !== null || state.comparison !== null || changes.selected !== null,
    menu: useSheetMenuHost(state, fileMenu),
  }
  const compared = useMemo(() => ({ id: file.id, filename: file.filename }), [file.id, file.filename])
  const [desk, setDesk] = useState<DeskSpot | null>(null)
  const interactive = state.reviewEnabled && review.load === 'ready'
  const measuring = holds(fileView.state, 'measure')
  const { annotations, documentId, selectedId, focus, findingFilter } = review
  const olderShown = !review.revisions.isCurrent
  const pins = useMemo(
    () => markPins(annotations, { documentId, selectedId, focus, findingFilter, older: olderShown, focused: true }),
    [annotations, documentId, selectedId, focus, findingFilter, olderShown]
  )
  const asking = interactive && review.revisions.isCurrent && Boolean(state.linkQuestion.question)
  const questionNamesTheSheet = asking && !measuring && hasUnconfirmedNewer(file)
  const revisionFacts = review.revisionChanges.changes?.revision ?? null
  const wide = state.layout.width === 'wide'
  const narrow = state.layout.width === 'narrow'
  const wordsShown = !meeting.bar && offersWords(state.planTools)
  const stepsThroughChanges = state.comparison !== null && state.layout.device === 'phone'
  const scaleTool = state.planTools.has('measure') ? fileView : null
  const checkScale = scaleCheck(calibration, scaleTool)
  const cardSheet = interactive && !wide && Boolean(review.draft || review.selectedId) && !marks.covered
  const roomSheet = interactive && !wide && rooms.selected !== null
  const coveredFoot = useStageFoot(well, [wide, marks.covered, cardSheet, roomSheet].join('|'))
  const cardOverPlan = cardSheet || (interactive && wide && state.layout.device !== 'pointer')
  const opened = cardOverPlan ? (review.draft ?? annotations.find((annotation) => annotation.id === selectedId) ?? null) : null
  useMarkAboveSheet({
    well,
    foot: wide ? 0 : coveredFoot,
    mark: opened && { key: `${review.draft ? 'draft' : selectedId}:${opened.page}:${opened.x}:${opened.y}`, page: opened.page, x: opened.x, y: opened.y },
  })
  const stage = usePlanStage(well)
  useExtentsFit({
    well,
    file: file.id,
    page: viewPage,
    rooms: rooms.pageOf(viewPage)?.rooms ?? NO_ROOMS,
    idle: sentTo === null && !viewerTarget && !plan.focus && !rooms.focus,
    look: plan.look,
  })
  const awaitsSheet = useIsSheetOnItsWay(file.id)
  if (!state.wellSeen) return awaitsSheet ? <></> : <PageAhead bleed={state.layout.device === 'phone'} />
  return (
    <ReviewStageContext.Provider value={stage}>
      <PdfDocumentView
        key={file.id}
        src={documentFileUrl(file.id)}
        picture={state.pagePicture}
        title={actions.name}
        page={opensAt}
        highlight={
          viewerTarget?.passage ?? (shownPage === null ? (linkedLocus.highlight ?? shownFinding?.highlight ?? null) : null)
        }
        regions={viewerTarget?.regions ?? null}
        highlightColor={viewerTarget?.regions?.length ? CITED_PLACE_TINT : undefined}
        focus={rooms.focus ?? plan.focus}
        onViewport={(viewport) => state.reportPage(viewport.page)}
        onPainted={(paint) => {
          receiveSheet(file.id)
          capturePosthog('document_page_painted', {
            ...paint,
            document_id: file.id,
            kind: state.pagePicture ? 'image' : 'pdf',
            placement: state.layout.placement,
            device: state.layout.device,
          })
        }}
        onFindSimilar={state.findSimilar}
        onLoadError={state.handlePdfFailed}
        bleed={state.layout.device === 'phone'}
        pageOverlay={
          interactive
            ? (page) => (
                <>
                  {review.revisions.isCurrent && <DrawingsLayer page={page} drawings={drawings} />}
                  {state.comparison?.page === page ? (
                    <PlanComparisonLayer page={page} comparison={state.comparison} newer={compared} isNamedElsewhere={stepsThroughChanges} inert={!looking(fileView.state)} />
                  ) : (
                    <ChangeMarks
                      page={page}
                      changes={changes}
                      revision={revisionFacts}
                      pins={pins}
                      touch={state.layout.device !== 'pointer'}
                      inert={!looking(fileView.state)}
                    />
                  )}
                  <PlanPageLayer page={page} calibration={calibration} {...marks} />
                  <PlanRoomsLayer page={page} rooms={rooms} tape={review.tape} active={looking(fileView.state)} cardBeside={wide} checkScale={checkScale} />
                </>
              )
            : undefined
        }
        stageCorner={
          interactive && drawings.page === null && !(narrow && (measuring || asking)) && !questionNamesTheSheet ? (
            <div className="flex flex-wrap items-center gap-1">
              <IndexChip file={file} review={review} changes={changes} serverOrigin={state.serverOrigin} inProject={state.projectId !== undefined} onOpenDocument={state.onOpenDocument} />
              {review.revisions.isCurrent && (
                <FileNameIndexNote
                  inName={file.revisionFacts?.fileNameSaysIndex}
                  titleBlock={indexCodeOf(file)}
                  className="bg-desk rounded-control px-2.5 py-1"
                />
              )}
            </div>
          ) : undefined
        }
        stageOverlay={
          <>
            {stepsThroughChanges && state.comparison && !awaitsSheet && <PlanComparisonSteps comparison={state.comparison} />}
            {state.answer && interactive && <PlaceOffView answer={state.answer} />}
            {interactive && review.revisions.isCurrent && drawings.page === null && !(!wide && (measuring || asking || state.comparison)) && (
              <DrawingsSwitch drawings={drawings} compact={narrow} />
            )}
            {drawings.page !== null && <DrawingStage key={drawings.page} page={drawings.page} drawings={drawings} well={well} />}
            {wordsShown && !stepsThroughChanges && drawings.page === null && <PlanRail state={state} footPx={wide ? 0 : coveredFoot} />}
            {desk && marks.menu && <DeskMenu at={desk} state={state} host={marks.menu} onClose={() => setDesk(null)} />}
          </>
        }
        onStageMenu={interactive ? (at, fit) => setDesk({ ...at, fit }) : undefined}
        toolbarLead={meeting.bar}
        toolbarNote={
          wordsShown && state.layout.device !== 'pointer' ? (
            <>
              {toolsAtFoot(state) && !stepsThroughChanges && drawings.page === null && <PlanToolRow state={state} />}
              <TouchHint waiting={fileView.state.wait} />
            </>
          ) : null
        }
        controls="plan"
        searchRequest={state.searchRequest}
        stageHead={
          measuring ? (
            <PlanMeasure review={review} page={viewPage} calibration={calibration} lead={<ScaleSuggestion doubt={rooms.doubtOn(viewPage)} />} />
          ) : asking ? (
            <LinkQuestionLine state={state.linkQuestion} file={file} onOpenDocument={state.onOpenDocument} />
          ) : state.comparison && !awaitsSheet ? (
            <PlanComparisonLine comparison={state.comparison} narrow={narrow} />
          ) : (
            <RoomsScaleLine
              rooms={rooms}
              page={viewPage}
              calibration={calibration}
              tool={scaleTool}
            />
          )
        }
        coveredFootPx={wide ? 0 : coveredFoot}
        sheetIsAboutFocus={!cardSheet}
        className={cn(
          'evidence-plan size-full has-[.excalidraw--mobile]:[&_[data-controls-dock]]:invisible',
          stepsThroughChanges && '[&_[data-controls-dock]]:invisible'
        )}
      />
      {interactive && <PlanCardSheet {...marks} />}
      {interactive && !wide && <PlanRoomSheet rooms={rooms} checkScale={checkScale} />}
      {marks.menu?.items.dialog}
    </ReviewStageContext.Provider>
  )
}

function PlanPicture({ state }: { state: DocumentViewState }): JSX.Element {
  const source = state.previewImageUrl ?? state.previewUrl ?? ''
  return (
    <Image
      src={source}
      alt={state.actions.name}
      width={0}
      height={0}
      sizes="(min-width: 1536px) 720px, 90vw"
      unoptimized={!isOptimizerEligible(source)}
      onError={state.handlePdfFailed}
      className="bg-sheet h-fit max-h-full w-auto max-w-full rounded-surface object-contain shadow-md"
    />
  )
}

function PlanUnavailable({ state }: { state: DocumentViewState }): JSX.Element {
  const { actions, isHeld, previewFailed, previewFailures, previewGone, previewMissing, t } = state
  const caption = previewGone
    ? t('preview.gone')
    : previewMissing
      ? t('preview.fileMissing')
      : previewFailed
        ? isHeld
          ? t('preview.heldNoPreview')
          : t('preview.loadFailed')
        : isFiledUnread(state.file.filename)
          ? t(isDrawingOriginal(state.file.filename) ? 'preview.filedUnreadDrawing' : 'preview.filedUnread')
          : t('preview.noInlinePreview')
  let action: ReactNode = null
  if (previewGone) {
    action = (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="gap-1.5"
        data-attr="document-gone-dismiss"
        onClick={() => dropFileSubject({ cleared: t('preview.goneCleared'), undo: t('preview.goneUndo') })}
      >
        <X className="size-3.5" aria-hidden />
        {t('preview.goneAction')}
      </Button>
    )
  } else if (previewMissing || (previewFailed && isHeld)) {
    action = null
  } else if (previewFailed) {
    action = (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="gap-1.5"
        onClick={previewFailures >= 2 ? () => window.location.reload() : state.loadPreview}
        data-testid="file-preview-retry"
      >
        <RotateCcw className="size-3.5" aria-hidden />
        {previewFailures >= 2 ? t('preview.reloadPage') : t('preview.tryAgain')}
      </Button>
    )
  } else {
    action = (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="gap-1.5"
        data-attr="document-download"
        onClick={() => void actions.download()}
        disabled={actions.isDownloading}
      >
        <Download className="size-3.5" aria-hidden />
        {t('preview.download')}
      </Button>
    )
  }
  return <PageMock kind={state.kind} caption={caption} action={action} />
}
