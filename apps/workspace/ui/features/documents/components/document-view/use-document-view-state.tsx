import { documentTitle } from '@/lib/documents/display-name'
import { surfaceOf } from '@/lib/documents/file-surface'
import { useMarksTally, useOpenMarks } from './marks-in-the-list'
import { useOpensAsPage } from './opens-as-page'
import { useViewPage } from './use-view-page'
import { citedPlace } from '../../lib/cited-place'
import { useServerOrigin } from '../../hooks/use-server-origin'
import { useWithFollowed } from '../../stores/followed-documents'
import { useOpenLinked } from '../../hooks/use-open-linked'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { firstFinding, quarantineVerdictOf, type QuarantineFinding } from '@/lib/upload-screening/quarantine'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { SimilarPassagesRequest } from '@/lib/similar-passages/types'
import { useSeenOnce } from '@/hooks/use-seen-once'
import { capturePosthog } from '@/lib/analytics/posthog'
import { inboxClient } from '@/lib/inbox/client'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'
import type { RevisionQuestionOutcome, RevisionQuestionSaid } from '../../lib/revision-question-client'
import { useCurrentProject } from '@/features/projects'
import { PRODUCT_NAME } from '@/lib/brand'
import { isSitePhoto } from '@/lib/annotations/site-photo-subject'
import { inferDocumentKind, namedAsDrawing } from '../../document-kind'
import { useDocumentActions } from '../document-actions'
import { isModelRead } from '../../lib/in-flight-wording'
import { isCitable, isCitableStatus, isNeverIndexed, isSettlingStatus } from '../document-status'
import { useFileFacts } from '../../hooks/use-file-facts'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { usePlanDrawings } from '../../plan-drawings/use-plan-drawings'
import { useDocumentReview } from '../../hooks/use-document-review'
import { usePassageMarks } from '../../hooks/use-passage-marks'
import { usePreviewLoader } from '../../hooks/use-preview-loader'
import { usePlanCalibration } from './plan-layer'
import { usePlanMarks } from './use-plan-marks'
import { useFileView, type StepFrom } from './use-file-view'
import type { FileTool } from '../../lib/file-view-machine'
import { usePlanChanges } from './use-plan-changes'
import { useRevisionQuestion } from './link-question-line'
import { usePlanRooms } from './use-plan-rooms'
import { useVisualDetails } from '../../hooks/use-visual-details'
import { useRoomCompany } from '../review/document-review'
import { reviewFilesHref } from '../../lib/open-review'
import { documentPageHref } from '../../lib/explorer-link'
import { useMailThreadRail } from '../mail-thread/use-mail-thread-rail'
import { useMailThreadHeaderFacts } from '../mail-thread/mail-thread-file'
import type { DocumentViewProps } from './document-view-props'
import { measuresOn, type ViewLayout } from './view-layout'
import { useAskedAreaShown, usePlanFrame } from './plan-frame'
import { usePlanAnswer, usePlanRevision } from './plan-answer'
import { useCanvasBeside, useViewerTargetShown } from './use-view-links'
import { useIsComparisonSentTo } from '@/features/chat/compared-on-plan'
import { usePlanComparison } from './plan-comparison'
import { useAnswerDraftHold, useBroughtAnswerMark } from './answer-draft-hold'
import {
  dropAskFrame,
  holdAskFrame,
  type AskedElement,
  type AskedPassage,
  type DrawnFrame,
  type FramedRegion,
} from '@/features/chat/ask-frame'
import { useHeldAskFocus } from '@/features/chat/held-ask'
import { dropAskedArea } from '@/features/chat/asked-area'
import { toast } from 'sonner'
import { useRouter } from 'next/navigation'
import { askInDocumentConversation } from '../../lib/ask-in-document'
import { askAboutFile } from '../../lib/ask-about-file'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import type { OutsideProjectShelf } from '../../lib/document-question'
import type { DocumentScope } from '../document-actions'
import { useModelViewController, type ModelLinkRoute, type ModelTool } from '@/features/bim/model-view'
import { handModelView, type BimModelHeaderView, type BimModelView } from '@/features/bim/model-handoff'
import { openModel as openModelBeside } from '../../open-model'

export function outsideProjectShelfOf(scope: DocumentScope): OutsideProjectShelf | null {
  if (scope === 'officeShelf') return 'office_shelf'
  return scope === 'personal' ? 'personal' : null
}

const VISUAL_CONTENT_TYPES = ['drawing', 'image', 'chart']

function useDetailsPanel(fileId: string) {
  const [open, setOpen] = useState(false)
  const detailsPanel = useRef<HTMLElement | null>(null)
  useEffect(() => {
    setOpen(false)
  }, [fileId])
  const openDetails = useCallback(() => setOpen(true), [])
  const closeDetails = useCallback(() => {
    const word = detailsPanel.current
      ?.closest('[data-testid="document-view"]')
      ?.querySelector<HTMLElement>('[data-testid="document-view-details-toggle"]')
    setOpen(false)
    requestAnimationFrame(() => word?.focus())
  }, [])
  const focusInDetails = useCallback(() => detailsPanel.current?.contains(document.activeElement) ?? false, [])
  return { detailsOpen: open, setDetailsOpen: setOpen, openDetails, closeDetails, detailsPanel, focusInDetails }
}

export function useDocumentViewState(props: DocumentViewProps, layout: ViewLayout) {
  const file = useWithFollowed(props.file)
  const {
    projectId,
    projectName,
    canManage = true,
    lifecyclePermissions,
    viewerUserId,
    onLifecycleChanged,
    onMarksChanged,
    scope = 'files',
    shelf = scope === 'officeShelf' ? 'office_shelf' : 'project',
    onClose,
    onReingested,
    onTagsUpdated,
    onOpenDocument,
    onRevisionChanged,
    onRenamed,
    onDeleted,
    onMoved,
    onArranged,
    onCopy,
    visible = true,
    showModels = true,
    canCollaborate = false,
    onAssigneesChanged,
  } = props
  const t = useTranslations(filesCopy)
  const currentProject = useCurrentProject()
  const closedProjectName =
    currentProject?.status === 'closed' && scope !== 'officeShelf' && (projectId ?? currentProject.id) === currentProject.id
      ? (projectName ?? currentProject.name)
      : null
  const showIndexedSection = !isNeverIndexed(file)
  const indexedReady = showIndexedSection && isCitableStatus(file.status)
  const indexedPending = showIndexedSection && isSettlingStatus(file.status) && !isModelRead(file.inFlight)
  const showIndexedHeading = indexedReady || indexedPending
  const discussHint =
    file.authoredBy && file.authoredBy !== 'user' && isNeverIndexed(file) ? t('authorship.notInKnowledge') : undefined
  const reviewViewer =
    projectId && lifecyclePermissions ? { permissions: lifecyclePermissions, userId: viewerUserId } : undefined
  const assigneeNames = Object.fromEntries(
    (file.assignees ?? []).flatMap((person) => (person.name ? [[person.userId, person.name] as const] : [])),
  )
  const chatHosted = useFilePreviewStore(
    (state) => state.file?.id === file.id && (state.mode === 'peek' || state.mode === 'expanded'),
  )
  const { detailsOpen, setDetailsOpen, openDetails, closeDetails, detailsPanel, focusInDetails } = useDetailsPanel(file.id)
  const [shownPage, setShownPage] = useState<number | 'turning' | null>(null)
  const turnFrame = useRef<number | null>(null)
  const kind = inferDocumentKind({
    filename: file.filename,
    contentType: file.contentType,
    tags: file.tags,
    authoredBy: file.authoredBy,
    mailThread: file.mailThread,
  })
  const surface = useMemo(
    () => surfaceOf({ contentType: file.contentType, filename: file.filename }),
    [file.contentType, file.filename]
  )
  const isModel = surface.kind === 'model'
  const isText = surface.kind === 'text'
  const isHeld = file.status === 'quarantined'
  const { opensAsPage, showAsText } = useOpensAsPage(file, isText && !isHeld && shelf !== 'session')

  const {
    previewUrl,
    previewImageUrl,
    isLoading,
    previewFailed,
    previewFailures,
    previewGone,
    previewMissing,
    previewText,
    previewRequest,
    loadPreview,
    handlePdfFailed,
  } = usePreviewLoader({ file, surface, loadsItself: opensAsPage })

  const isPhoto = isSitePhoto(file)
  const pagePicture = surface.kind === 'pages' && surface.picture
  const isFailed = file.status === 'failed'
  const heldVerdict = useMemo(
    () => (isHeld ? quarantineVerdictOf({ quarantine: file.quarantine }) : null),
    [isHeld, file.quarantine]
  )
  const [shownFinding, setShownFinding] = useState<QuarantineFinding | null>(null)
  useEffect(() => {
    setShownFinding(firstFinding(heldVerdict))
  }, [file.id, heldVerdict])
  const fileFacts = useFileFacts(file)
  const responsibleNames = (file.assignees ?? [])
    .map((person) => person.name || person.email || '')
    .filter(Boolean)
    .join(', ')
  const hasVisualContent = (file.contentTypes ?? []).some((c) => VISUAL_CONTENT_TYPES.includes(c))
  const hasOwnershipBlock = file.authoredBy === 'agent' || canCollaborate || Boolean(projectId && !chatHosted)

  const [wellRef, wellSeen] = useSeenOnce<HTMLDivElement>()
  const pagesInWell = surface.kind === 'pages' && Boolean(previewUrl)
  const reviewEnabled = pagesInWell && !isHeld
  const opened = visible && !isHeld
  useEffect(() => {
    if (opened) void inboxClient.markRevisionRead(file.id).catch(() => undefined)
  }, [opened, file.id])
  const replacedBy = file.revision?.supersededBy ?? null
  const replaces = file.revision?.supersedes
  const reviewRevision = useMemo(() => ({ replacedBy, replaces: replaces ?? [] }), [replacedBy, replaces])
  const review = useAnswerDraftHold(useDocumentReview(file.id, {
    enabled: reviewEnabled,
    viewerUserId,
    revision: reviewRevision,
    changeItems: false,
    agent: {
      projectId: scope === 'officeShelf' ? null : projectId,
      fileName: file.filename,
      shownName: documentTitle(file),
      versionState: file.versionState ?? null,
      shelf,
      chatHosted,
    },
  }), file.id)
  const textMarked = isText && (opensAsPage || Boolean(previewText)) && !isHeld
  const passageMarks = usePassageMarks(file.id, { enabled: textMarked, viewerUserId, revision: reviewRevision })
  const discussion = isText ? passageMarks.review : review
  const discussed = reviewEnabled || textMarked
  useMarksTally(file, { discussion, discussed, onMarksChanged })
  const narrow = layout.width === 'narrow'
  const drawings = usePlanDrawings(file.id, { enabled: reviewEnabled, room: review.room })
  const calibration = usePlanCalibration(review)
  const plan = usePlanMarks({
    documentId: file.id,
    review: discussion,
    enabled: discussed,
    addressedWithoutDocument: chatHosted,
    measures: !isText && measuresOn(layout.device),
  })
  useBroughtAnswerMark(discussion, plan.bring, file.id)
  const router = useRouter()
  const openLinked = useOpenLinked({ from: file, besideChat: chatHosted })
  const mayChat = lifecyclePermissions ? lifecyclePermissions.includes('project:chat') : true
  const askShelf = projectId ? null : outsideProjectShelfOf(scope)
  const folderShelf = useMemo((): CopyTarget | null => (projectId ? { scope: 'project', projectId } : askShelf && { scope: askShelf }), [projectId, askShelf])
  const filed = Boolean(projectId) || askShelf !== null
  const canAsk = reviewEnabled && mayChat && (chatHosted || filed)
  const canAskDocument = !isHeld && mayChat && filed
  const askRefusal = canAsk && !review.revisions.isCurrent ? t('preview.drawingTools.askOnlyCurrent') : null
  const shownVersion = review.revisions.shown?.versionId ?? null
  const askAbout = useCallback(
    (about: FramedRegion | AskedElement | AskedPassage | null) => {
      const drawn: DrawnFrame | null = !about
        ? null
        : 'globalId' in about
          ? { element: about }
          : 'text' in about
            ? { passage: about }
            : { region: about, drawnOn: shownVersion }
      if (drawn) dropAskedArea()
      if (!chatHosted && askShelf) askAboutFile({ projectId: null, shelf: askShelf, file, navigate: (href) => router.push(href) })
      if (chatHosted || askShelf) {
        if (drawn) holdAskFrame(file.id, drawn)
        return
      }
      void askInDocumentConversation({ projectId: projectId ?? null, file, scope, frame: drawn, navigate: (href) => router.push(href) }).then(
        (outcome) => {
          if (outcome === 'refused') toast.error(t('preview.view.askRefused'))
          else if (outcome === 'failed') toast.error(t('preview.view.askFailed'))
        }
      )
    },
    [askShelf, chatHosted, file, projectId, router, scope, shownVersion, t]
  )
  const holdsPlace = isModel || isText
  const canAskHeld = holdsPlace && !isHeld && mayChat && (chatHosted || filed)
  useHeldAskFocus({ documentId: file.id, fileName: file.filename, versionId: null, versionState: file.versionState ?? null, shelf }, holdsPlace && chatHosted)
  const parked = useFilePreviewStore((state) => state.file?.id === file.id && state.hidden)
  useEffect(() => {
    if (parked) dropAskFrame(file.id)
  }, [parked, file.id])
  const viewerTarget = useFilePreviewStore((state) => (state.viewerTarget?.fileId === file.id ? state.viewerTarget : null))
  const isSentTo = useIsComparisonSentTo(file.id)
  const answerRevision = usePlanRevision(file.id, {
    enabled: (chatHosted || isSentTo) && reviewEnabled,
    olderShown: review.revisions.isCurrent ? null : review.revisions.shown,
  })
  const answer = usePlanAnswer(file.id, {
    enabled: chatHosted,
    look: plan.look,
    revision: answerRevision,
    targeted: viewerTarget !== null || plan.linkedLocus.page !== null || review.selectedId !== null,
  })
  const comparison = usePlanComparison(file.id, { enabled: (chatHosted || isSentTo) && reviewEnabled, visible: opened, look: plan.look, revision: answerRevision })
  const asked = useAskedAreaShown(file.id, { besideChat: chatHosted, answer, revision: answerRevision })
  const frame = usePlanFrame({
    documentId: file.id,
    review,
    interactive: reviewEnabled && review.load === 'ready',
    canAsk,
    askRefusal,
    asked,
    layout,
    onAsk: askAbout,
  })
  const readTypes = file.contentTypes
  const holdsDrawing = readTypes && readTypes.length > 0 ? readTypes.includes('drawing') : namedAsDrawing(file)
  const rooms = usePlanRooms({
    documentId: file.id,
    enabled: reviewEnabled && review.load === 'ready' && review.canMeasure && review.revisions.isCurrent && holdsDrawing,
    review,
    calibrations: calibration.calibrations,
    me: review.me,
    narrow,
    details: setDetailsOpen,
    planFocus: plan.focus,
    dropFrame: frame.dropOffered,
  })
  const sentTo = shownPage === 'turning' ? null : (shownPage ?? plan.linkedLocus.page ?? shownFinding?.page ?? null)
  const isLedElsewhere = shownPage !== null || sentTo !== null || viewerTarget !== null || answer !== null || comparison !== null || review.selectedId !== null
  const { reportedPage, reportPage, opensAt, viewPage } = useViewPage({ fileId: file.id, isLoading, sentTo, isLedElsewhere })
  const fileView = useFileView({ review, calibration, frame, rooms, arm: plan.arm, page: viewPage, answer })
  const modelProjectId = scope === 'officeShelf' ? null : (projectId ?? null)
  const modelLinkRoute = useMemo<ModelLinkRoute>(
    () => (scope === 'officeShelf' ? 'officeShelf' : scope === 'files' && projectId ? { projectId } : null),
    [scope, projectId]
  )
  const openOtherModel = useCallback(
    (header: BimModelHeaderView, view: BimModelView) => {
      if (!onOpenDocument) {
        openModelBeside(header, view, modelProjectId)
        return
      }
      handModelView(header.documentId, view)
      onOpenDocument(header.documentId)
    },
    [onOpenDocument, modelProjectId]
  )
  const model = useModelViewController({
    enabled: isModel,
    documentId: file.id,
    filename: file.filename,
    projectId: modelProjectId,
    linkRoute: modelLinkRoute,
    openModel: openOtherModel,
    canCollaborate,
    ask: canAskHeld ? askAbout : null,
    touch: layout.device !== 'pointer',
    measures: measuresOn(layout.device),
  })
  const { select: selectMark } = review
  const { select: selectRoom, selected: roomShown } = rooms
  const makeRoomForChanges = useCallback(() => {
    setDetailsOpen(false)
    if (!narrow) return
    selectMark(null)
    selectRoom(null)
  }, [narrow, selectMark, selectRoom, setDetailsOpen])
  const changes = usePlanChanges({
    documentId: file.id,
    review,
    look: plan.look,
    linkedMark: plan.linkedMark,
    linkedChanges: plan.linkedChanges,
    replaced: replacedBy !== null,
    fileStatus: file.status,
    beforeOpen: makeRoomForChanges,
    rooms: rooms.pages,
  })
  const { close: closeChanges, stepBack: changesStepBack } = changes
  useEffect(() => {
    if (detailsOpen) closeChanges()
  }, [detailsOpen, closeChanges])
  const { dropAim: dropRoomAim } = rooms
  useEffect(() => {
    if (!detailsOpen) dropRoomAim()
  }, [detailsOpen, dropRoomAim])
  const { awaitComparison } = review.revisionChanges
  const told = useCallback(
    (revisions: RevisionQuestionOutcome['revisions']) => {
      for (const { id, revision } of revisions) onRevisionChanged?.(id, revision)
    },
    [onRevisionChanged]
  )
  const answered = useCallback(
    (answer: RevisionQuestionSaid, outcome: RevisionQuestionOutcome, stillShown: boolean) => {
      told(outcome.revisions)
      if (stillShown && answer !== 'no' && outcome.answered.some((pair) => pair.newerId === file.id)) awaitComparison()
    },
    [awaitComparison, file.id, told]
  )
  const linkQuestion = useRevisionQuestion({
    documentId: file.id,
    enabled: reviewEnabled && review.load === 'ready' && review.canAnnotate,
    generation: `${file.revision?.newest?.id ?? ''}:${isSettlingStatus(file.status)}`,
    onAnswered: answered,
    onUndone: told,
  })
  const { setDraft: placeDraft } = review
  const annotateChange = useCallback(
    (change: ChangeView) => {
      closeChanges()
      const box = change.newerBox
      placeDraft({ page: change.page, shape: 'region', x: box.x, y: box.y, w: box.w, h: box.h, body: change.words })
      capturePosthog('revision_change_annotated', { document_id: file.id, guard: change.guard ?? 'none', kind: change.kind })
    },
    [closeChanges, file.id, placeDraft]
  )
  const { bring } = plan
  const { openTool } = model
  const leaveThread = (): boolean => {
    if (!discussion.draft && discussion.selectedId === null) return false
    discussion.setDraft(null)
    discussion.select(null)
    return true
  }
  const stepBack = (from?: StepFrom): boolean => {
    const inDetails = focusInDetails()
    if (detailsOpen && !calibration.setting && (narrow || inDetails)) {
      if (inDetails) closeDetails()
      else setDetailsOpen(false)
      return true
    }
    if (narrow && changesStepBack()) return true
    if (isText && leaveThread()) return true
    if (isModel ? model.stepBack() : fileView.stepBack(from) || frame.dropHeld()) return true
    if (changesStepBack()) return true
    if (!detailsOpen) return false
    setDetailsOpen(false)
    return true
  }
  useCanvasBeside(chatHosted && visible && !parked, file, stepBack)
  const openModelTool = useCallback(
    (tool: ModelTool) => {
      setDetailsOpen(false)
      openTool(tool)
    },
    [setDetailsOpen, openTool]
  )
  const { draft: cardDraft, selectedId: cardMark } = discussion
  useEffect(() => {
    if (narrow && (cardDraft || cardMark)) setDetailsOpen(false)
  }, [narrow, cardDraft, cardMark, setDetailsOpen])
  useEffect(() => {
    if (narrow && (cardDraft || cardMark || roomShown)) closeChanges()
  }, [narrow, cardDraft, cardMark, roomShown, closeChanges])
  const showMark = useCallback(
    (annotationId: string) => {
      if (narrow) setDetailsOpen(false)
      bring(annotationId)
    },
    [narrow, setDetailsOpen, bring]
  )
  const planTools = useMemo(() => {
    const offered = new Set<FileTool>()
    if (!reviewEnabled || review.load !== 'ready') return offered
    if (measuresOn(layout.device) && review.tape.available) offered.add('measure')
    if (review.canAnnotate) offered.add('point')
    if (canAsk && layout.device !== 'pointer') offered.add('ask')
    return offered
  }, [reviewEnabled, review.load, review.tape.available, review.canAnnotate, canAsk, layout.device])
  const refusedTools = useMemo(() => (askRefusal ? { ask: askRefusal } : {}), [askRefusal])
  const takesRooms = planTools.has('measure') && review.tape.available && holdsDrawing
  const takeRoom = () => {
    if (narrow) setDetailsOpen(false)
    fileView.hold('room')
  }

  const mailRail = useMailThreadRail({ projectId, file, openDetails })
  const threadFacts = useMailThreadHeaderFacts(mailRail.mailThread)
  const openMarks = useOpenMarks({ discussion, discussed, showMark, openDetails })
  const markLinkBase =
    projectId && scope !== 'officeShelf' && typeof window !== 'undefined'
      ? new URL(reviewFilesHref(projectId, { documentId: file.id }), window.location.origin).toString()
      : null
  const { locale } = useLocale()
  const company = useRoomCompany(discussion.room)
  const presenceNames = [...company.people.map((person) => person.name), ...(company.piloti ? [PRODUCT_NAME] : [])]
  const presenceSentence =
    presenceNames.length > 0
      ? t('annotations.peopleHere', {
          count: presenceNames.length,
          names: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(presenceNames),
        })
      : null
  useEffect(() => {
    loadPreview()
    return () => previewRequest.current?.abort()
  }, [loadPreview, previewRequest])

  const { details, detailsFailed, detailsLoading, retryDetails } = useVisualDetails({
    file,
    hasVisualContent,
    setShownPage,
    turnFrame,
  })

  const showPage = useCallback(
    (page: number) => {
      if (narrow) setDetailsOpen(false)
      setShownPage('turning')
      if (turnFrame.current !== null) cancelAnimationFrame(turnFrame.current)
      turnFrame.current = requestAnimationFrame(() => {
        turnFrame.current = null
        setShownPage(page)
      })
    },
    [narrow, setDetailsOpen]
  )
  useViewerTargetShown(viewerTarget, showPage, plan.look)

  const handleDeleted = useCallback(
    (fileId: string) => {
      onDeleted?.(fileId)
      onClose?.()
    },
    [onDeleted, onClose]
  )
  const actions = useDocumentActions({ document: file, scope, onReingested, onDeleted: handleDeleted })
  const pageHref = documentPageHref({ scope, projectId, folderId: file.folderId, documentId: file.id })
  const protocolFiling =
    projectId && scope !== 'officeShelf' && closedProjectName === null && discussion.canAnnotate
      ? { target: { projectId, folderId: file.folderId ?? null }, documentName: actions.name }
      : null

  const handleReingest = useCallback(() => void actions.reingest(), [actions])

  const [searchAsked, setSearchAsked] = useState<{ fileId: string; count: number } | null>(null)
  if (searchAsked && searchAsked.fileId !== file.id) setSearchAsked(null)
  const askSearch = useCallback(
    () => setSearchAsked((asked) => ({ fileId: file.id, count: asked?.fileId === file.id ? asked.count + 1 : 1 })),
    [file.id]
  )
  const searchRequest = searchAsked?.fileId === file.id ? searchAsked.count : 0
  const searchable = pagesInWell && !pagePicture

  const [similarAsk, setSimilarAsk] = useState<SimilarPassagesRequest | null>(null)
  const findSimilar = isCitable(file)
    ? ({ text, page }: { text: string; page: number }) =>
        setSimilarAsk({
          document: { kind: 'stored', documentId: file.id },
          passage: { text, page, cited: false },
          projectId: projectId ?? null,
        })
    : undefined

  const serverOrigin = useServerOrigin(scope === 'officeShelf' ? undefined : projectId, file, () => onReingested?.(file.id, 'pending'))

  return {
    serverOrigin,
    actions,
    assigneeNames,
    canCollaborate,
    canManage,
    chatHosted,
    closedProjectName,
    details,
    detailsFailed,
    detailsLoading,
    detailsOpen,
    detailsPanel,
    closeDetails,
    stepBack,
    discussHint,
    file,
    folderShelf,
    fileFacts: threadFacts ?? fileFacts,
    findSimilar,
    handleDeleted,
    handlePdfFailed,
    handleReingest,
    hasOwnershipBlock,
    hasVisualContent,
    heldVerdict,
    indexedReady,
    isFailed,
    isHeld,
    isLoading,
    isPhoto,
    kind,
    layout,
    linkedLocus: plan.linkedLocus,
    model,
    openModelTool,
    loadPreview,
    onAssigneesChanged,
    onClose,
    onLifecycleChanged,
    onArranged,
    onCopy,
    onMoved,
    onOpenDocument,
    onRenamed,
    onReingested,
    onRevisionChanged,
    onTagsUpdated,
    openMarks,
    pageHref,
    pagePicture,
    pagesInWell,
    presenceSentence,
    previewFailed,
    previewFailures,
    previewGone,
    previewImageUrl,
    previewMissing,
    previewText,
    previewUrl,
    projectId,
    protocolFiling,
    responsibleNames,
    retryDetails,
    review,
    calibration,
    plan,
    changes,
    annotateChange,
    linkQuestion,
    rooms,
    frame,
    answer,
    comparison,
    askAbout,
    askPassage: canAskHeld && isText ? askAbout : null,
    cited: isText ? citedPlace(viewerTarget, plan.linkedLocus) : null,
    discussed,
    discussion,
    opensAsPage,
    openLinked,
    showAsText,
    passageMarks: textMarked ? passageMarks : null,
    askSearch,
    searchable,
    searchRequest,
    canAsk,
    canAskDocument,
    planTools,
    drawings,
    refusedTools,
    fileView,
    sentTo,
    opensAt,
    viewPage,
    reportedPage,
    reportPage,
    takeRoom,
    takesRooms,
    holdsDrawing,
    showMark,
    markLinkBase,
    reviewEnabled,
    reviewViewer,
    scope,
    setDetailsOpen,
    setShownFinding,
    setShownPage,
    setSimilarAsk,
    showIndexedHeading,
    showModels,
    showPage,
    shownFinding,
    shownPage,
    similarAsk,
    surface,
    t,
    viewerTarget,
    viewerUserId,
    wellRef,
    wellSeen,
    ...mailRail,
  }
}

export type DocumentViewState = ReturnType<typeof useDocumentViewState>
