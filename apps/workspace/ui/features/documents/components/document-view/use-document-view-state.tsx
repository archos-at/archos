import { INLINE_PREVIEW_CONTENT_TYPES, isHtmlViewSource, isPagePicture, isRenditionSource } from '@/lib/documents/preview-types'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { firstFinding, quarantineVerdictOf, type QuarantineFinding } from '@/lib/upload-screening/quarantine'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { SimilarPassagesRequest } from '@/lib/similar-passages/types'
import { useSeenOnce } from '@/hooks/use-seen-once'
import { showsRevisionsSection } from '@/lib/documents/revision-timeline'
import { isLive, type MarkTally } from '@/lib/annotations/types'
import { ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCurrentProject } from '@/features/projects'
import { PRODUCT_NAME } from '@/lib/brand'
import { isSitePhoto } from '@/lib/annotations/site-photo-subject'
import { isTextPageType } from '../file-text-page'
import { inferDocumentKind } from '../../document-kind'
import type { OpenMarksAtApproval } from '../document-review-controls'
import { useDocumentActions } from '../document-actions'
import { isCitable, isCitableStatus, isNeverIndexed, isSettlingStatus } from '../document-status'
import { useFileFacts } from '../../hooks/use-file-facts'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { useDocumentReview } from '../../hooks/use-document-review'
import type { TapeMode } from '../../hooks/use-sheet-tape'
import { usePreviewLoader } from '../../hooks/use-preview-loader'
import { useReviewLink } from '../../hooks/use-review-link'
import { useVisualDetails } from '../../hooks/use-visual-details'
import { useRoomCompany } from '../review/document-review'
import { reviewFilesHref } from '../../lib/open-review'
import { useMailThreadRail } from '../mail-thread/use-mail-thread-rail'
import { useMailThreadHeaderFacts } from '../mail-thread/mail-thread-file'
import { DrawingTools, drawingToolsOffered } from '../drawing-tools'
import type { DocumentViewProps } from './document-view-props'
import { measuresOn, type ViewLayout } from './view-layout'

const PREVIEW_TYPES: readonly string[] = INLINE_PREVIEW_CONTENT_TYPES

const VISUAL_CONTENT_TYPES = ['drawing', 'image', 'chart']

function useDetailsPanel(fileId: string) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setOpen(false)
  }, [fileId])
  const openDetails = useCallback(() => setOpen(true), [])
  return { detailsOpen: open, setDetailsOpen: setOpen, openDetails }
}

export function useDocumentViewState(props: DocumentViewProps, layout: ViewLayout) {
  const {
    file,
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
    showMetadataPanel = true,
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
  const showIndexedSection = showMetadataPanel && !isNeverIndexed(file)
  const indexedReady = showIndexedSection && isCitableStatus(file.status)
  const indexedPending = showIndexedSection && isSettlingStatus(file.status)
  const showIndexedHeading = indexedReady || indexedPending
  const discussHint =
    file.authoredBy && file.authoredBy !== 'user' && isNeverIndexed(file) ? t('authorship.notInKnowledge') : undefined
  const reviewViewer =
    projectId && lifecyclePermissions ? { permissions: lifecyclePermissions, userId: viewerUserId } : undefined
  const assigneeNames = Object.fromEntries(
    (file.assignees ?? []).flatMap((person) => (person.name ? [[person.userId, person.name] as const] : [])),
  )
  const revisionsShown = showsRevisionsSection({
    facts: file.revision ?? null,
    versionCount: file.versionCount,
    hasViewer: reviewViewer !== undefined,
  })
  const chatHosted = useFilePreviewStore(
    (state) => state.file?.id === file.id && (state.mode === 'peek' || state.mode === 'expanded'),
  )
  const { detailsOpen, setDetailsOpen, openDetails } = useDetailsPanel(file.id)
  const [shownPage, setShownPage] = useState<number | 'turning' | null>(null)
  const turnFrame = useRef<number | null>(null)
  const kind = inferDocumentKind({
    filename: file.filename,
    contentType: file.contentType,
    tags: file.tags,
  })
  const isModel = kind === 'model'
  const isOfficeRendition = isRenditionSource(file)
  const canPreview = PREVIEW_TYPES.includes(file.contentType ?? '') || isOfficeRendition
  const isTextual = isTextPageType(file.contentType)
  const isHtmlView = !isOfficeRendition && isHtmlViewSource(file)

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
    renditionType,
  } = usePreviewLoader({ file, canPreview, isTextual, isOfficeRendition })

  const isImage = !isOfficeRendition && (file.contentType ?? '').startsWith('image/')
  const isPhoto = isImage && isSitePhoto(file)
  const pagePicture = isImage && isPagePicture(file.contentType)
  const shownType = isOfficeRendition ? renditionType : file.contentType
  const isFailed = file.status === 'failed'
  const isHeld = file.status === 'quarantined'
  const heldVerdict = useMemo(
    () => (isHeld ? quarantineVerdictOf({ quarantine: file.quarantine, errorMessage: file.errorMessage }) : null),
    [isHeld, file.quarantine, file.errorMessage]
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
  const pagesInWell = canPreview && Boolean(previewUrl) && (shownType === 'application/pdf' || pagePicture)
  const reviewEnabled = pagesInWell && showMetadataPanel && !isHeld
  const replacedBy = file.revision?.supersededBy ?? null
  const replaces = file.revision?.supersedes
  const reviewRevision = useMemo(() => ({ replacedBy, replaces: replaces ?? [] }), [replacedBy, replaces])
  const review = useDocumentReview(file.id, {
    enabled: reviewEnabled,
    viewerUserId,
    revision: reviewRevision,
    piloti: {
      projectId: scope === 'officeShelf' ? null : projectId,
      fileName: file.filename,
      versionState: file.versionState ?? null,
      shelf,
      chatHosted,
    },
  })
  const shownMarks = file.marks ?? null
  useEffect(() => {
    if (!reviewEnabled || review.load !== 'ready' || !onMarksChanged) return
    const { open, proposed, forYou } = review.counts
    const tally: MarkTally | null = open + proposed > 0 ? { open, proposed, forYou } : null
    const same =
      tally === null
        ? shownMarks === null
        : shownMarks !== null &&
          shownMarks.open === tally.open &&
          shownMarks.proposed === tally.proposed &&
          shownMarks.forYou === tally.forYou
    if (!same) onMarksChanged(file.id, tally)
  }, [reviewEnabled, review.load, review.counts, shownMarks, onMarksChanged, file.id])
  const [reviewOpen, setReviewOpen] = useState(false)
  const inlineViewer = wellSeen && !reviewOpen
  const reviewPage = useRef<number | null>(null)
  const onReviewPage = useCallback((page: number) => {
    reviewPage.current = page
  }, [])
  const reviewWasOpen = useRef(false)
  useEffect(() => {
    const was = reviewWasOpen.current
    reviewWasOpen.current = reviewOpen
    if (reviewOpen) {
      if (!was) reviewPage.current = null
      return
    }
    const page = reviewPage.current
    reviewPage.current = null
    if (was && page !== null) setShownPage(page)
  }, [reviewOpen])

  const { reviewFocus, reviewTool, linkedLocus, openReview, onReviewOpenChange } = useReviewLink({
    file,
    inChat: chatHosted,
    pagesInWell,
    reviewOpen,
    setReviewOpen,
    review,
  })

  const mailRail = useMailThreadRail({ projectId, file, openDetails })
  const threadFacts = useMailThreadHeaderFacts(mailRail.mailThread)
  const openMarks = useMemo((): OpenMarksAtApproval | null => {
    if (!reviewEnabled) return null
    const onOpen = () => openReview()
    if (review.load === 'ready') {
      return { status: 'counted', open: review.counts.open, proposed: review.counts.proposed, onOpen }
    }
    return review.load === 'loading' ? { status: 'loading' } : { status: 'unavailable', onOpen }
  }, [reviewEnabled, review.load, review.counts.open, review.counts.proposed, openReview])
  const popoutHref =
    projectId && scope !== 'officeShelf' && typeof window !== 'undefined'
      ? new URL(reviewFilesHref(projectId, { documentId: file.id }), window.location.origin).toString()
      : undefined
  const { locale } = useLocale()
  const company = useRoomCompany(review.room)
  const presenceNames = [...company.people.map((person) => person.name), ...(company.piloti ? [PRODUCT_NAME] : [])]
  const presenceSentence =
    presenceNames.length > 0
      ? t('annotations.peopleHere', {
          count: presenceNames.length,
          names: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(presenceNames),
        })
      : null
  const annotateLead =
    reviewEnabled && review.load === 'ready' && review.canAnnotate ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <ToolbarTextButton
            className="text-foreground gap-1 px-2 [&_svg]:size-3.5"
            data-testid="inline-annotate"
            onClick={() => openReview(undefined, 'point')}
          >
            <MessageSquarePlus aria-hidden />
            {t('annotations.annotate')}
          </ToolbarTextButton>
        </TooltipTrigger>
        <TooltipContent side="top">{t('annotations.annotateHint')}</TooltipContent>
      </Tooltip>
    ) : undefined
  const { setMode: setTapeMode } = review.tape
  const openDrawingTool = useCallback(
    (mode: TapeMode) => {
      if (mode === 'count') return openReview(undefined, 'count')
      setTapeMode(mode)
      openReview(undefined, 'measure')
    },
    [setTapeMode, openReview]
  )
  const drawingTools =
    reviewEnabled && measuresOn(layout.device) && drawingToolsOffered(review) ? (
      <DrawingTools onOpen={openDrawingTool} />
    ) : undefined

  useEffect(() => {
    loadPreview()
    return () => previewRequest.current?.abort()
  }, [loadPreview, previewRequest])

  const { details, detailsFailed, detailsLoading, retryDetails } = useVisualDetails({
    file,
    showMetadataPanel,
    hasVisualContent,
    setShownPage,
    turnFrame,
  })

  const narrow = layout.width === 'narrow'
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
  const viewerTarget = useFilePreviewStore((state) => (state.viewerTarget?.fileId === file.id ? state.viewerTarget : null))
  const viewerTargetKey = viewerTarget?.key ?? null
  const viewerTargetPage = viewerTarget?.page ?? null
  useEffect(() => {
    if (viewerTargetKey !== null && viewerTargetPage !== null) showPage(viewerTargetPage)
  }, [viewerTargetKey, viewerTargetPage, showPage])

  const handleDeleted = useCallback(
    (fileId: string) => {
      onDeleted?.(fileId)
      onClose?.()
    },
    [onDeleted, onClose]
  )
  const actions = useDocumentActions({ document: file, scope, onReingested, onDeleted: handleDeleted })

  const handleReingest = useCallback(() => void actions.reingest(), [actions])

  const [similarAsk, setSimilarAsk] = useState<SimilarPassagesRequest | null>(null)
  const findSimilar = isCitable(file)
    ? ({ text, page }: { text: string; page: number }) =>
        setSimilarAsk({
          document: { kind: 'stored', documentId: file.id },
          passage: { text, page, cited: false },
          projectId: projectId ?? null,
        })
    : undefined

  return {
    actions,
    annotateLead,
    assigneeNames,
    canCollaborate,
    canManage,
    canPreview,
    chatHosted,
    closedProjectName,
    details,
    detailsFailed,
    detailsLoading,
    detailsOpen,
    discussHint,
    drawingTools,
    file,
    fileFacts: threadFacts ?? fileFacts,
    findSimilar,
    handleDeleted,
    handlePdfFailed,
    handleReingest,
    hasOwnershipBlock,
    hasVisualContent,
    heldVerdict,
    indexedReady,
    inlineViewer,
    isFailed,
    isHeld,
    isHtmlView,
    isImage,
    isLoading,
    isModel,
    isOfficeRendition,
    isPhoto,
    isTextual,
    kind,
    layout,
    linkedLocus,
    loadPreview,
    onAssigneesChanged,
    onClose,
    onLifecycleChanged,
    onOpenDocument,
    onRenamed,
    onReingested,
    onReviewOpenChange,
    onReviewPage,
    onRevisionChanged,
    onTagsUpdated,
    openMarks,
    openReview,
    pagePicture,
    pagesInWell,
    popoutHref,
    presenceSentence,
    previewFailed,
    previewFailures,
    previewGone,
    previewImageUrl,
    previewMissing,
    previewText,
    previewUrl,
    projectId,
    responsibleNames,
    retryDetails,
    review,
    reviewEnabled,
    reviewFocus,
    reviewOpen,
    reviewTool,
    reviewViewer,
    revisionsShown,
    scope,
    setDetailsOpen,
    setShownFinding,
    setShownPage,
    setSimilarAsk,
    showIndexedHeading,
    showMetadataPanel,
    showModels,
    showPage,
    shownFinding,
    shownPage,
    shownType,
    similarAsk,
    t,
    viewerTarget,
    viewerUserId,
    wellRef,
    wellSeen,
    ...mailRail,
  }
}

export type DocumentViewState = ReturnType<typeof useDocumentViewState>
