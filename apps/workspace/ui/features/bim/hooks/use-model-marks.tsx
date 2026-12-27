'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCopyText, useDocumentReview, type DocumentReview, type ReviewDraft } from '@/features/documents'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import type { ViewpointInput, ViewpointView } from '@/lib/annotations/viewpoint-wire'
import { ModelPins } from '../components/model-pins'
import type { BimViewerElement, ViewerVisibility } from '../lib/model-index'
import type { BimModelView } from '../lib/model-link'
import type { BimViewerCameraState } from '../lib/viewer-camera'
import { addSnapshot } from '../lib/viewpoint-client'
import {
  firstRestoredSelection,
  type CaptureNotices,
  type ViewerBridge,
  type ViewerPin,
  type ViewpointCapture,
} from '../lib/viewpoint-bridge'
import type { RestoredViewpoint } from '../lib/viewpoint'
import { MAX_PINNED_MARKS, markViewKey, useMarkViewpoints } from './use-mark-viewpoints'

export type MarksNotice =
  | { kind: 'missing'; count: number }
  | { kind: 'planes'; count: number }
  | { kind: 'captureFailed' }
  | { kind: 'jumpFailed' }
  | { kind: 'snapshotFailed' }
  | { kind: 'cut'; notices: CaptureNotices }

export type MarksFilter = 'open' | 'closed'

const onView = (mark: AnnotationView): boolean => mark.anchor === 'view'

function asInput(view: ViewpointView): ViewpointInput {
  return { camera: view.camera, clippingPlanes: view.clippingPlanes, components: view.components }
}

export function pinOf(mark: AnnotationView, viewpoint: ViewpointView): ViewerPin {
  return {
    id: mark.id,
    world: viewpoint.pin?.point ?? null,
    globalIds: viewpoint.pin ? [] : viewpoint.components.selection.slice(0, 50),
  }
}

export interface ModelMarksStage {
  model: { documentId: string } | null
  modelId: string | null
  elementList: readonly BimViewerElement[]
  elementsLoading: boolean
  view: Pick<BimModelView, 'mark' | 'element' | 'model'>
  setView: (patch: Partial<BimModelView>) => void
  canCollaborate: boolean
  hrefOf: ((view: BimModelView) => string) | null
  viewport: {
    camera: BimViewerCameraState
    visibility: { restore: (edits: ViewerVisibility) => void }
    status: { phase: string }
  }
}

interface Draft {
  place: ReviewDraft
  picture: Blob | null
  pictureUrl: string | null
}

export function useModelMarks(stage: ModelMarksStage) {
  const { model, modelId, elementList, elementsLoading, viewport, view, setView } = stage
  const documentId = modelId && model ? model.documentId : null
  const canJump = viewport.status.phase === 'ready' && !elementsLoading && elementList.length > 0
  const base = useDocumentReview(documentId ?? '', { enabled: documentId !== null, askOnCanvas: false })

  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<MarksFilter>('open')
  const [capturing, setCapturing] = useState(false)
  const [captureNonce, setCaptureNonce] = useState(0)
  const [restore, setRestore] = useState<{ nonce: number; viewpoint: ViewpointInput } | null>(null)
  const [notice, setNotice] = useState<MarksNotice | null>(null)
  const [draft, setDraftState] = useState<Draft | null>(null)
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map())
  const [restoredElement, setRestoredElement] = useState<string | null>(null)
  const reached = useRef<string | null>(null)
  const restoreNonce = useRef(0)
  const pending = useRef<ViewpointInput | null>(null)
  const awaitedMark = useRef<string | null>(null)
  /** The capture somebody still waits for, with the words that belong to it. */
  const wantedCapture = useRef<{ words?: string } | null>(null)

  const dropDraft = useCallback(() => {
    setDraftState((current) => {
      if (current?.pictureUrl) URL.revokeObjectURL(current.pictureUrl)
      return null
    })
    base.setDraft(null)
  }, [base])

  const draftRef = useRef(draft)
  draftRef.current = draft
  const picturesRef = useRef(pictures)
  picturesRef.current = pictures
  const opened = useRef<string | null>(null)
  const linked = useRef<string | null>(null)
  useEffect(() => {
    opened.current = null
    linked.current = null
    awaitedMark.current = null
    setPictures(new Map())
    setOpen(false)
    setCapturing(false)
    setDraftState(null)
    setNotice(null)
    setFilter('open')
    return () => {
      for (const url of picturesRef.current.values()) URL.revokeObjectURL(url)
      if (draftRef.current?.pictureUrl) URL.revokeObjectURL(draftRef.current.pictureUrl)
    }
  }, [documentId])
  const create = useCallback<DocumentReview['create']>(
    async (content, place) => {
      const held = draftRef.current
      const created = await base.create(content, place ?? held?.place ?? null)
      if (!created || !held || !documentId) return created
      setDraftState(null)
      if (held.picture && held.pictureUrl) {
        const url = held.pictureUrl
        setPictures((current) => new Map(current).set(created.viewpoint?.id ?? created.id, url))
        addSnapshot(documentId, created.id, held.picture).catch(() =>
          setNotice({ kind: 'snapshotFailed' })
        )
      }
      return created
    },
    [base, documentId]
  )

  const review = useMemo<DocumentReview>(
    () => ({ ...base, create }),
    [base, create]
  )

  const marks = useMemo(() => review.annotations.filter(onView), [review.annotations])
  const counts = useMemo(
    () => ({
      open: marks.filter(isLive).length,
      closed: marks.filter((mark) => !isLive(mark)).length,
    }),
    [marks]
  )
  const listed = useMemo(
    () =>
      marks
        .filter((mark) => (filter === 'open' ? isLive(mark) : !isLive(mark)))
        .sort((a, b) => b.number - a.number),
    [marks, filter]
  )
  const pinned = useMemo(() => marks.filter(isLive).slice(0, MAX_PINNED_MARKS), [marks])
  const wanted = useMemo(
    () => pinned.flatMap((mark) => (mark.viewpoint ? [{ annotationId: mark.id, viewpointId: mark.viewpoint.id }] : [])),
    [pinned]
  )
  const { viewpoints, read } = useMarkViewpoints(documentId, wanted)
  const pins = useMemo(
    () =>
      pinned.flatMap((mark) => {
        const viewpoint = mark.viewpoint ? viewpoints.get(markViewKey({ annotationId: mark.id, viewpointId: mark.viewpoint.id })) : undefined
        return viewpoint ? [pinOf(mark, viewpoint)] : []
      }),
    [pinned, viewpoints]
  )

  const byElement = useMemo(() => {
    const found = new Map<string, AnnotationView>()
    for (const mark of pinned) {
      const viewpoint = mark.viewpoint ? viewpoints.get(markViewKey({ annotationId: mark.id, viewpointId: mark.viewpoint.id })) : undefined
      if (viewpoint?.pin?.globalId) found.set(viewpoint.pin.globalId, mark)
    }
    return found
  }, [pinned, viewpoints])

  const jump = useCallback(
    async (annotationId: string) => {
      awaitedMark.current = annotationId
      if (!canJump) return
      setNotice(null)
      try {
        const viewpointId = marks.find((mark) => mark.id === annotationId)?.viewpoint?.id
        const viewpoint = asInput(await read(annotationId, viewpointId))
        if (awaitedMark.current !== annotationId) return
        pending.current = viewpoint
        restoreNonce.current += 1
        setRestore({ nonce: restoreNonce.current, viewpoint })
      } catch {
        if (awaitedMark.current === annotationId) setNotice({ kind: 'jumpFailed' })
      }
    },
    [read, canJump, marks]
  )

  const onRestored = useCallback(
    (restored: RestoredViewpoint) => {
      const viewpoint = pending.current
      pending.current = null
      if (!viewpoint) return
      const expressIdByGlobalId = new Map(
        elementList.map((element) => [element.globalId, element.expressId] as const)
      )
      const element = firstRestoredSelection(
        viewpoint.components?.selection ?? [],
        expressIdByGlobalId
      )
      viewport.visibility.restore(restored.visibility)
      setView({
        element: element ?? undefined,
        storey: undefined,
        camera: {
          ...viewport.camera,
          orthographic: viewpoint.camera ? viewpoint.camera.type === 'orthographic' : viewport.camera.orthographic,
          section: restored.section,
        },
      })
      reached.current = null
      setRestoredElement(element)
      setNotice(
        restored.missing > 0
          ? { kind: 'missing', count: restored.missing }
          : restored.ignoredPlanes > 0
            ? { kind: 'planes', count: restored.ignoredPlanes }
            : null
      )
    },
    [elementList, setView, viewport.camera, viewport.visibility]
  )

  const openMark = useCallback(
    (annotationId: string | null) => {
      wantedCapture.current = null
      review.select(annotationId)
      awaitedMark.current = annotationId
      if (!annotationId) return
      setOpen(true)
      dropDraft()
      void jump(annotationId)
    },
    [review, dropDraft, jump]
  )

  const startMark = useCallback((words?: string) => {
    wantedCapture.current = { words }
    awaitedMark.current = null
    setOpen(true)
    setNotice(null)
    review.select(null)
    dropDraft()
    setCapturing(true)
    setCaptureNonce((nonce) => nonce + 1)
  }, [review, dropDraft])

  const onViewpoint = useCallback(
    (capture: ViewpointCapture | null) => {
      const wanted = wantedCapture.current
      wantedCapture.current = null
      setCapturing(false)
      if (!wanted) return
      if (!capture) {
        setNotice({ kind: 'captureFailed' })
        return
      }
      const place: ReviewDraft = {
        page: 1,
        shape: 'point',
        x: capture.place.x,
        y: capture.place.y,
        w: null,
        h: null,
        viewpoint: capture.viewpoint,
        ...(wanted.words ? { body: wanted.words } : {}),
      }
      setDraftState({
        place,
        picture: capture.snapshot,
        pictureUrl: capture.snapshot ? URL.createObjectURL(capture.snapshot) : null,
      })
      base.setDraft(place)
      setNotice(
        Object.values(capture.notices).some(Boolean)
          ? { kind: 'cut', notices: capture.notices }
          : null
      )
    },
    [base]
  )

  const jumpRef = useRef(jump)
  jumpRef.current = jump
  const selectRef = useRef(review.select)
  selectRef.current = review.select
  const markInLink = view.mark ?? null
  const listedInLink = markInLink !== null && marks.some((mark) => mark.id === markInLink)
  useEffect(() => {
    if (!markInLink || !listedInLink || opened.current === markInLink) return
    opened.current = markInLink
    setOpen(true)
    const mark = marks.find((one) => one.id === markInLink)
    if (mark && !isLive(mark)) setFilter('closed')
    selectRef.current(markInLink)
  }, [markInLink, listedInLink, marks])
  useEffect(() => {
    if (!markInLink || !documentId || !canJump || linked.current === markInLink) return
    linked.current = markInLink
    void jumpRef.current(markInLink)
  }, [markInLink, documentId, canJump])

  const close = useCallback(() => {
    wantedCapture.current = null
    awaitedMark.current = null
    setOpen(false)
    setCapturing(false)
    dropDraft()
    review.select(null)
  }, [review, dropDraft])

  const toggle = useCallback(() => (open ? close() : setOpen(true)), [open, close])

  const selectedId = review.selectedId
  const bridge = useMemo<ViewerBridge | undefined>(
    () =>
      documentId
        ? {
            captureNonce,
            onViewpoint,
            restore,
            onRestored,
            pins,
            pinNodes: (
              <ModelPins marks={pinned} pins={pins} selectedId={selectedId} onOpen={openMark} />
            ),
          }
        : undefined,
    [documentId, captureNonce, onViewpoint, restore, onRestored, pins, pinned, selectedId, openMark]
  )

  const selectedElement = view.element ?? null
  useEffect(() => {
    if (restoredElement === null) return
    if (selectedElement === restoredElement) reached.current = restoredElement
    else if (reached.current === restoredElement) setRestoredElement(null)
  }, [selectedElement, restoredElement])
  const canvasOverride =
    restoredElement !== null && restoredElement === selectedElement
      ? { zoomToSelection: false as const }
      : null

  const hrefOf = stage.hrefOf
  const copyText = useCopyText()
  const copyMarkLink = useCallback(
    (annotation: AnnotationView) => {
      if (!hrefOf) return
      const href = hrefOf({ ...(view.model ? { model: view.model } : {}), mark: annotation.id })
      copyText(`${window.location.origin}${href}`)
    },
    [view.model, hrefOf, copyText]
  )
  const copyLink = hrefOf ? copyMarkLink : undefined

  const pictureOf = useCallback(
    (annotation: Pick<AnnotationView, 'id' | 'viewpoint'>) =>
      pictures.get(annotation.viewpoint?.id ?? annotation.id) ?? null,
    [pictures]
  )

  return {
    available: documentId !== null,
    documentId,
    review,
    marks,
    byElement,
    listed,
    counts,
    filter,
    setFilter,
    open,
    setOpen,
    toggle,
    close,
    capturing,
    draft: draft ? { ...draft.place, pictureUrl: draft.pictureUrl } : null,
    dropDraft,
    startMark,
    openMark,
    jump,
    canJump,
    canCapture: viewport.status.phase === 'ready',
    copyLink,
    notice,
    dismissNotice: () => setNotice(null),
    bridge,
    canvasOverride,
    pictureOf,
    canPickAssignee: stage.canCollaborate,
  }
}

export type ModelMarks = ReturnType<typeof useModelMarks>
