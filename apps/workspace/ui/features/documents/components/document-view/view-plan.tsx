import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import Image from 'next/image'
import { Download, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { capturePosthog } from '@/lib/analytics/posthog'
import { documentFileUrl, documentViewUrl } from '@/lib/documents/urls'
import { isOptimizerEligible } from '@/lib/images/optimizable'
import { cn } from '@/lib/utils'
import { LazyHtmlView as HtmlView } from '@/features/html-views/lazy'
import { PdfDocumentView } from '@/features/knowledge'
import { BcfFileActions } from '@/features/bim'
import { EVIDENCE_INK } from '@/shared/cards/look'
import { isBcfFilename } from '@/lib/bim/types'
import type { RoomView } from '@/lib/document-rooms/wire'
import { dropFileSubject } from '../../lib/open-file-peek'
import { PlanCardSheet, PlanMeasure, PlanPageLayer, type PlanLayerProps } from './plan-layer'
import { ArmedHint, PlanTools, offersWords, type ArmedWait } from './plan-tools'
import { AnnotateHelp } from '../review/annotate-help'
import { MeasureHelp } from '../review/measure/measure-help'
import { ChangeMarks, markPins } from './change-marks'
import { IndexChip } from './index-chip'
import { LinkQuestionLine } from './link-question-line'
import { PlanRoomSheet, PlanRoomsLayer } from './plan-rooms'
import { useExtentsFit, usePlanStage, useStageFoot } from './stage-fit'
import { ReviewStageContext } from '../review/review-stage'
import { RoomsScaleLine, ScaleSuggestion, scaleCheck } from './rooms-scale'
import { PageMock } from './page-mock'
import { FileTextPage } from '../file-text-page'
import { PassagePill } from './passage-pill'
import { PassageMarksLayer } from './passage-marks-layer'
import { ModelView } from './ifc-viewers'
import type { DocumentViewState } from './use-document-view-state'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { PlanFrame } from './plan-frame'
import type { ReviewCalibration } from '../../hooks/use-review-calibration'
import type { PlanTool } from './use-plan-marks'
import type { ViewMeeting } from './view-round'

const CITED_PLACE_TINT = EVIDENCE_INK
const NO_ROOMS: readonly RoomView[] = []

export function ViewPlan({ state, meeting }: { state: DocumentViewState; meeting: ViewMeeting }): JSX.Element {
  const { isLoading, pagesInWell, previewUrl, surface, wellRef } = state
  const isModel = surface.kind === 'model'
  const fillsWell = isModel || pagesInWell
  const [well, setWell] = useState<HTMLDivElement | null>(null)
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
      tabIndex={0}
      className={cn(
        'bg-desk focus-visible:ring-ring/60 relative flex min-h-0 min-w-0 flex-1 justify-center focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
        fillsWell
          ? 'overflow-hidden'
          : 'overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] [&>*]:my-auto',
      )}
    >
      {isModel ? (
        <ModelView model={state.model} narrow={state.layout.width === 'narrow'} />
      ) : (
        <PlanContent
          state={state}
          meeting={meeting}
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
  well,
  loading,
  shown,
}: {
  state: DocumentViewState
  meeting: ViewMeeting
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
  if (loading) {
    const converting = surface.kind === 'pages' && surface.converted
    return <PageMock skeleton caption={converting ? t('preview.renditionPending') : undefined} />
  }
  if (previewText) return <PlanText state={state} />
  if (shown) return state.pagesInWell ? <PlanPages state={state} meeting={meeting} well={well} /> : <PlanPicture state={state} />
  return <PlanUnavailable state={state} />
}

function PlanText({ state }: { state: DocumentViewState }): JSX.Element | null {
  const { file, passageMarks, previewText, t } = state
  const sourceRef = useRef<HTMLDivElement | null>(null)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  if (!previewText) return null
  return (
    <div ref={setFrame} className="relative h-fit w-full max-w-[720px]" data-testid="passage-frame">
      <FileTextPage
        text={previewText.text}
        truncated={previewText.truncated}
        contentType={file.contentType}
        truncatedLabel={t('preview.textTruncated')}
        passageSource={file.id}
        sourceRef={sourceRef}
      />
      {passageMarks && <PassageMarksLayer marks={passageMarks} sourceRef={sourceRef} />}
      <PassagePill documentId={file.id} onAsk={state.askPassage} onMark={passageMarks?.mark ?? null} container={frame} />
    </div>
  )
}

function PlanPages({ state, meeting, well }: { state: DocumentViewState; meeting: ViewMeeting; well: HTMLElement | null }): JSX.Element {
  const { actions, calibration, changes, file, linkedLocus, plan, review, rooms, shownFinding, shownPage, viewerTarget } = state
  const sentTo = shownPage === 'turning' ? null : (shownPage ?? linkedLocus.page ?? shownFinding?.page ?? null)
  const [reported, setReported] = useState<{ file: string; page: number } | null>(null)
  if (reported !== null && reported.file !== file.id) setReported(null)
  const reportedPage = reported?.page ?? null
  const viewPage = reportedPage ?? sentTo ?? 1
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
    drawing: state.drawing,
    quiet: state.answer !== null || changes.selected !== null,
  }
  const interactive = state.reviewEnabled && review.load === 'ready'
  const measuring = state.toolInHand === 'measure' || state.toolInHand === 'room'
  const marksInert = state.toolInHand !== null || review.tool !== 'select' || review.draft !== null
  const { annotations, documentId, selectedId, focus, findingFilter } = review
  const olderShown = !review.revisions.isCurrent
  const pins = useMemo(
    () => markPins(annotations, { documentId, selectedId, focus, findingFilter, older: olderShown, focused: true }),
    [annotations, documentId, selectedId, focus, findingFilter, olderShown]
  )
  const asking = interactive && review.revisions.isCurrent && Boolean(state.linkQuestion.question)
  const revisionFacts = review.revisionChanges.changes?.revision ?? null
  const pointing = review.tool === 'select' && !review.draft && !calibration.setting
  const wide = state.layout.width === 'wide'
  const narrow = state.layout.width === 'narrow'
  const waitingOn = calibration.setting ? null : waitingTool(state.toolInHand, review, state.frame, { page: viewPage, calibration })
  const wordsShown = !meeting.bar && offersWords(state.planTools)
  const scaleTool = state.planTools.has('measure') ? plan : null
  const checkScale = scaleCheck(calibration, scaleTool)
  const cardSheet = interactive && !wide && Boolean(review.draft || review.selectedId) && !marks.covered
  const roomSheet = interactive && !wide && rooms.selected !== null
  const coveredFoot = useStageFoot(well, [wide, marks.covered, cardSheet, roomSheet].join('|'))
  const stage = usePlanStage(well)
  useExtentsFit({
    well,
    file: file.id,
    page: viewPage,
    rooms: rooms.pageOf(viewPage)?.rooms ?? NO_ROOMS,
    idle: sentTo === null && !viewerTarget && !plan.focus && !rooms.focus,
    look: plan.look,
  })
  if (!state.wellSeen) return <PageMock skeleton />
  return (
    <ReviewStageContext.Provider value={stage}>
      <PdfDocumentView
        key={file.id}
        src={documentFileUrl(file.id)}
        picture={state.pagePicture}
        title={actions.name}
        page={sentTo}
        highlight={
          viewerTarget?.passage ?? (shownPage === null ? (linkedLocus.highlight ?? shownFinding?.highlight ?? null) : null)
        }
        regions={viewerTarget?.regions ?? null}
        highlightColor={viewerTarget?.regions?.length ? CITED_PLACE_TINT : undefined}
        focus={rooms.focus ?? plan.focus}
        onViewport={(viewport) => setReported({ file: file.id, page: viewport.page })}
        onPainted={(paint) =>
          capturePosthog('document_page_painted', {
            ...paint,
            document_id: file.id,
            kind: state.pagePicture ? 'image' : 'pdf',
            placement: state.layout.placement,
            device: state.layout.device,
          })
        }
        onFindSimilar={state.findSimilar}
        onLoadError={state.handlePdfFailed}
        bleed={state.layout.device === 'phone'}
        pageOverlay={
          interactive
            ? (page) => (
                <>
                  <ChangeMarks
                    page={page}
                    changes={changes}
                    revision={revisionFacts}
                    pins={pins}
                    touch={state.layout.device !== 'pointer'}
                    inert={marksInert}
                  />
                  <PlanPageLayer page={page} calibration={calibration} {...marks} />
                  <PlanRoomsLayer page={page} rooms={rooms} tape={review.tape} active={pointing} cardBeside={wide} checkScale={checkScale} />
                </>
              )
            : undefined
        }
        stageCorner={
          interactive && !(narrow && (measuring || asking)) ? (
            <IndexChip file={file} review={review} changes={changes} onOpenDocument={state.onOpenDocument} />
          ) : undefined
        }
        toolbarLead={
          meeting.bar ??
          (wordsShown ? (
            <PlanTools
              offered={state.planTools}
              inHand={state.toolInHand}
              onArm={state.takeTool}
              refused={state.refusedTools}
              help={{
                measure: <MeasureHelp touch={state.layout.device !== 'pointer'} onSheet={review.tape.unscaled(review.tape.page ?? viewPage)} />,
                point: <AnnotateHelp touch={state.layout.device !== 'pointer'} />,
              }}
            />
          ) : null)
        }
        toolbarNote={wordsShown ? <ArmedHint waiting={waitingOn} touch={state.layout.device !== 'pointer'} /> : null}
        controls="plan"
        searchRequest={state.searchRequest}
        stageHead={
          measuring ? (
            <PlanMeasure review={review} page={viewPage} calibration={calibration} lead={<ScaleSuggestion doubt={rooms.doubtOn(viewPage)} />} />
          ) : asking ? (
            <LinkQuestionLine state={state.linkQuestion} />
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
        className="evidence-plan size-full"
      />
      {interactive && <PlanCardSheet {...marks} />}
      {interactive && !wide && <PlanRoomSheet rooms={rooms} checkScale={checkScale} />}
    </ReviewStageContext.Provider>
  )
}

const waitingTool = (
  inHand: PlanTool | null,
  review: Pick<DocumentReview, 'draft' | 'tape'>,
  frame: Pick<PlanFrame, 'offered' | 'held'>,
  { page, calibration }: { page: number; calibration: Pick<ReviewCalibration, 'canCalibrate' | 'shown'> }
): ArmedWait | null => {
  if (inHand === 'point') return review.draft === null ? 'point' : null
  if (inHand === 'ask') return frame.offered === null && frame.held === null ? 'ask' : null
  if (inHand === null) return null
  const { tape } = review
  if (tape.mode === 'count' || tape.reading !== null) return null
  if (tape.points.length > 0) return tape.mode === 'drawn' && tape.phase === 'placing' ? 'chain' : null
  const unscaled = tape.unscaled(tape.page ?? page)
  if (unscaled && tape.mode === 'drawn') return 'sheet'
  if (unscaled) return !calibration.shown ? null : calibration.canCalibrate ? 'setScale' : 'noScale'
  return tape.mode === 'room' ? 'room' : 'measure'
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
