import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useLocale, useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'

import { supportsWebGpu, type BimViewerElement } from '../lib/model-index'
import {
  buildModelHref,
  buildModelQuery,
  buildOfficeShelfModelHref,
  withModelView,
  type BimModelTab,
  type BimModelView,
} from '../lib/model-link'
import { stageLevels, stageModelMatched } from '../lib/stage-model'
import {
  groundLevel,
  heightAboveFloor,
  levelNamed,
  modeOf,
  modelCamera,
  planCamera,
} from '../lib/plan-mode'
import { cutOverFloor, type BimViewerCameraState } from '../lib/viewer-camera'
import { dropModelView, onModelViewHanded, readModelView } from '../lib/model-view-handoff'
import { createHoverStore } from '../lib/hover-store'
import type { BimModelHeaderView } from '../lib/model-header'
import { back } from '@/features/documents'

import { elementName, modelMenuEntries } from '../lib/model-menu'
import { classmates, classTitle, isolationOf, namedClass } from '../lib/model-classes'
import { modelViewOf, type ModelLayer } from '../lib/model-view-state'
import { useModelSearch } from './use-model-search'
import type { ViewerContextTarget } from './ifc-viewer-canvas-contract'

import {
  useBimElementDetail,
  useBimElements,
  useBimModelSource,
  useDocumentBimModel,
  useProjectBimModels,
} from '../hooks/use-bim-model'
import { useCopyLink } from '../hooks/use-copy-link'
import { useModelViewport } from '../hooks/use-model-viewport'
import { useStageCapture } from '../hooks/use-stage-capture'
import { useStageHistory } from '../hooks/use-stage-history'
import { useModelMarks } from '../hooks/use-model-marks'
import { useModelCheck } from '../hooks/use-model-check'

import { NO_ELEMENTS } from './model-stage-helpers'

export type ModelTool = 'structure' | 'tables' | 'check' | 'marks'

export const TOOL_TAB: Record<Exclude<ModelTool, 'marks'>, BimModelTab> = {
  structure: 'structure',
  tables: 'quantities',
  check: 'compliance',
}

export type ModelLinkRoute = { projectId: string } | 'officeShelf' | null

export interface ModelViewOptions {
  enabled: boolean
  documentId: string
  filename: string
  projectId: string | null
  linkRoute: ModelLinkRoute
  canCollaborate: boolean
  ask: ((element: { globalId: string; name: string | null; ifcClass: string | null; storey: string | null }) => void) | null
  touch: boolean
  measures: boolean
  openModel: (header: BimModelHeaderView, view: BimModelView) => void
}

interface ShownView {
  for: string | null
  view: BimModelView
}

export function useModelViewController(options: ModelViewOptions) {
  const { enabled, documentId, filename, projectId, linkRoute, canCollaborate, ask, touch, measures, openModel } = options
  const t = useTranslations(bimCopy)
  const { locale } = useLocale()
  const own = enabled ? documentId : null

  const [shown, setShown] = useState<ShownView>(() => ({ for: own, view: readModelView(own) }))
  const stale = shown.for !== own
  if (stale) setShown({ for: own, view: readModelView(own) })
  const view = stale ? readModelView(own) : shown.view
  const viewRef = useRef(view)
  useLayoutEffect(() => {
    viewRef.current = view
  }, [view])
  const { history, setHistory, pushStep, asOneStep } = useStageHistory()
  const hoverStore = useMemo(() => createHoverStore(), [])

  const showView = useCallback(
    (next: BimModelView) => {
      viewRef.current = next
      setShown({ for: own, view: next })
    },
    [own]
  )

  useLayoutEffect(() => {
    setHistory([])
    hoverStore.clear()
    dropModelView(own)
    if (!own) return
    return onModelViewHanded((documentId) => {
      if (documentId !== own) return
      const handed = readModelView(own)
      dropModelView(own)
      if (buildModelQuery(handed) === buildModelQuery(viewRef.current)) return
      pushStep({ view: viewRef.current, visibility: null })
      showView(handed)
    })
  }, [own, setHistory, hoverStore, pushStep, showView])

  const setView = useCallback(
    (patch: Partial<BimModelView>) => {
      const current = viewRef.current
      const next = withModelView(current, patch)
      if (buildModelQuery(next) === buildModelQuery(current)) return
      pushStep({ view: current, visibility: null })
      showView(next)
    },
    [pushStep, showView]
  )

  const projectModels = useProjectBimModels(enabled ? projectId : null)
  const shelfModel = useDocumentBimModel(enabled && !projectId ? documentId : null)
  const lookup = projectId ? projectModels : shelfModel
  const models = useMemo(() => {
    if (!enabled) return null
    if (projectId) return projectModels.data
    if (shelfModel.data === null) return shelfModel.isLoading ? null : []
    return [shelfModel.data]
  }, [enabled, projectId, projectModels.data, shelfModel.data, shelfModel.isLoading])
  const model = useMemo(
    () => models?.find((candidate) => candidate.documentId === documentId) ?? null,
    [models, documentId]
  )
  const openedAnother = models !== null && view.model !== undefined && !stageModelMatched(model, view.model)
  const modelId = model?.status === 'ready' ? model.id : null

  useEffect(() => {
    setHistory((stack) =>
      stack.some((step) => step.visibility)
        ? stack.map((step) => ({ view: step.view, visibility: null })).filter((step) => step.view)
        : stack
    )
  }, [modelId, setHistory])

  const storey = view.storey ?? null
  const selectedGlobalId = view.element ?? null

  const {
    data: elements,
    isLoading: elementsLoading,
    error: elementsError,
    reload: reloadElements,
  } = useBimElements(modelId)
  const elementList = elements ?? NO_ELEMENTS
  const detail = useBimElementDetail(modelId, selectedGlobalId)
  const webGpu = useMemo(() => supportsWebGpu(), [])
  const source = useBimModelSource(modelId, webGpu)

  const { captureFailed, handleCapture } = useStageCapture(model?.filename ?? null)

  const stageRef = useRef<HTMLDivElement>(null)
  const focusViewport = useCallback(() => {
    const root = stageRef.current
    if (!root) return
    const canvas = root.querySelector('canvas')
    if (canvas) canvas.focus()
    else root.focus()
  }, [])

  const highlights = useMemo(
    () =>
      (view.highlights ?? []).map((group) => ({
        globalIds: group.globalIds,
        label:
          group.label ??
          t(`health.severity.${group.status === 'fail' ? 'error' : group.status === 'warning' ? 'warning' : 'info'}`),
        status: group.status,
      })),
    [view.highlights, t]
  )

  const [propertiesFor, setPropertiesFor] = useState<string | null>(null)
  const propertiesOpen = own !== null && propertiesFor === own
  const setPropertiesOpen = useCallback((open: boolean) => setPropertiesFor(open ? own : null), [own])
  const handleSelect = useCallback(
    (element: Pick<BimViewerElement, 'globalId' | 'storeyName'> | null) => {
      if (!element) {
        setPropertiesOpen(false)
        setView({ element: undefined })
        return
      }
      const elementStorey = element.storeyName ?? null
      setView({
        element: element.globalId,
        ...(elementStorey !== null && storey !== null && elementStorey !== storey ? { storey: elementStorey } : {}),
      })
    },
    [setView, storey, setPropertiesOpen]
  )

  const viewport = useModelViewport({
    sourceUrl: source.data,
    onReload: source.reload,
    elements: elementList,
    highlights,
    isolatedStorey: storey,
    selectedGlobalId,
    onSelect: handleSelect,
    xray: view.xray ?? false,
    camera: view.camera,
    onCameraChange: (camera) => setView({ camera }),
    compact: touch,
    onCapture: handleCapture,
    onVisibilityEdit: (previous) => pushStep({ view: null, visibility: previous }),
  })

  const shownName = model?.filename ?? filename
  const hrefOf = useMemo(() => {
    if (linkRoute === null) return null
    return (next: BimModelView): string => {
      const named = { ...next, model: shownName }
      return linkRoute === 'officeShelf' ? buildOfficeShelfModelHref(named) : buildModelHref(linkRoute.projectId, named)
    }
  }, [linkRoute, shownName])

  const marks = useModelMarks({
    model,
    modelId,
    elementList,
    elementsLoading,
    view: { ...view, model: shownName },
    setView,
    canCollaborate,
    viewport,
    hrefOf,
  })

  const goBack = useCallback(() => {
    const previous = history.at(-1)
    if (!previous) return
    setHistory((stack) => stack.slice(0, -1))
    if (previous.visibility) viewport.visibility.restore(previous.visibility)
    if (previous.view) showView(previous.view)
  }, [history, setHistory, viewport.visibility, showView])

  const toolTab = view.tab ?? null
  const { setOpen: setMarksOpen, close: closeMarks } = marks
  const openTool = useCallback(
    (tool: ModelTool) => {
      setPropertiesOpen(false)
      if (tool === 'marks') {
        setView({ tab: undefined })
        setMarksOpen(true)
        return
      }
      closeMarks()
      setView({ tab: TOOL_TAB[tool] })
    },
    [setView, setMarksOpen, closeMarks, setPropertiesOpen]
  )
  const closeTool = useCallback(() => {
    setView({ tab: undefined })
    focusViewport()
  }, [setView, focusViewport])

  const openProperties = useCallback(() => {
    closeMarks()
    setView({ tab: undefined })
    setPropertiesOpen(true)
    requestAnimationFrame(() => stageRef.current?.querySelector<HTMLElement>('[role="complementary"][data-focus-start]')?.focus())
  }, [closeMarks, setView, setPropertiesOpen])
  const closeProperties = useCallback(() => {
    setPropertiesOpen(false)
    focusViewport()
  }, [focusViewport, setPropertiesOpen])

  const toggleMeasure = useCallback(() => {
    if (!measures) return
    viewport.measure.setActive(!viewport.measure.active)
  }, [measures, viewport.measure])

  const ready = viewport.status.phase === 'ready'
  const measureKey = useCallback(
    (key: string): boolean => {
      if (key.toLowerCase() !== 'm' || !measures || !ready) return false
      viewport.measure.setActive(!viewport.measure.active)
      return true
    },
    [measures, ready, viewport.measure]
  )

  const levels = useMemo(() => stageLevels(model?.summary), [model?.summary])
  const cutDefault = viewport.defaultCut(levelNamed(levels, storey)?.elevation ?? null)
  const section = viewport.section
  const mode = modeOf(viewport.camera)
  const toggleSection = useCallback(
    () => viewport.setSection(section ? null : viewport.cutFacing(cutDefault)),
    [viewport, section, cutDefault]
  )

  const storeyBase = viewport.bounds?.storeyBaseMetres ?? 0
  const floorOf = useCallback(
    (name: string | null): number | null => {
      const elevation = levelNamed(levels, name)?.elevation ?? null
      return elevation === null ? null : elevation + storeyBase
    },
    [levels, storeyBase]
  )
  const check = useModelCheck({ open: toolTab === 'compliance', view, viewRef, showView, floorOf, fit: viewport.fit, marks })
  const cutAboveFloor = heightAboveFloor(section, floorOf(storey))

  const cutFollowing = useCallback(
    (camera: BimViewerCameraState, from: string | null, to: string | null): BimViewerCameraState => {
      const floor = floorOf(to)
      if (!camera.section || camera.section.axis || floor === null) return camera
      const above = heightAboveFloor(camera.section, floorOf(from)) ?? undefined
      return { ...camera, section: { ...camera.section, atMetres: cutOverFloor(floor, above) } }
    },
    [floorOf]
  )

  const showStorey = useCallback(
    (name: string | null) => {
      const camera = viewport.camera
      const next = name === null && modeOf(camera) === 'plan' ? modelCamera(camera) : cutFollowing(camera, storey, name)
      setView({ storey: name ?? undefined, element: undefined, ...(next === camera ? {} : { camera: next }) })
    },
    [viewport.camera, cutFollowing, storey, setView]
  )

  const showPlan = useCallback(() => {
    const name = floorOf(storey) === null ? groundLevel(levels) : storey
    const floor = floorOf(name)
    const above = heightAboveFloor(viewport.camera.section, floorOf(storey)) ?? undefined
    const atMetres = floor === null ? viewport.defaultCut(null) : cutOverFloor(floor, above)
    asOneStep(() => {
      if (name !== storey) setView({ storey: name ?? undefined })
      viewport.applyCamera(planCamera(atMetres))
    })
  }, [storey, levels, floorOf, viewport, asOneStep, setView])
  const showModel = useCallback(() => viewport.applyCamera(modelCamera(viewport.camera)), [viewport])

  const openedOnPlanRef = useRef<string | null>(null)
  const boundsKnown = viewport.bounds !== null
  useEffect(() => {
    if (!own || openedOnPlanRef.current === own || !ready || !boundsKnown) return
    openedOnPlanRef.current = own
    const current = viewRef.current
    if (current.camera || current.storey || current.element || current.mark || current.highlights || current.tab) return
    const name = groundLevel(levels)
    const floor = floorOf(name)
    if (name === null || floor === null) return
    showView(withModelView(current, { storey: name, camera: planCamera(cutOverFloor(floor)) }))
  }, [own, ready, boundsKnown, levels, floorOf, showView])

  const { copied, copyFailed, copyLink } = useCopyLink()
  const copyViewLink = useMemo(() => {
    if (!hrefOf) return null
    return () => copyLink(`${typeof window === 'undefined' ? '' : window.location.origin}${hrefOf(view)}`)
  }, [copyLink, hrefOf, view])

  const openOtherModel = useCallback(
    (header: BimModelHeaderView) => {
      if (header.documentId === documentId) return
      openModel(header, { ...(view.tab ? { tab: view.tab } : {}) })
    },
    [documentId, openModel, view.tab]
  )

  const measureLabels = useMemo(
    () => ({ horizontal: t('viewer.measure.horizontal'), vertical: t('viewer.measure.vertical'), locale }),
    [t, locale]
  )

  const unresolvedHighlights =
    elementsLoading || elementsError !== null
      ? 0
      : viewport.highlights.reduce((sum, group) => sum + group.unresolved.length, 0)
  const cappedHighlights = (view.highlights ?? []).reduce(
    (sum, group) => sum + Math.max(0, (group.total ?? 0) - group.globalIds.length),
    0
  )

  const stageWarning = useMemo((): { text: string; retry: boolean } | null => {
    if (captureFailed) return { text: t('viewer.capture.failed'), retry: false }
    if (copyFailed) return { text: t('link.failed'), retry: false }
    if (elementsError !== null) return { text: t('stage.elementsFailed'), retry: true }
    if (openedAnother) {
      return { text: t('stage.otherModel', { wanted: view.model ?? '', opened: model?.filename ?? '' }), retry: false }
    }
    if (unresolvedHighlights > 0) {
      return {
        text: unresolvedHighlights === 1 ? t('card.unresolvedOne') : t('card.unresolved', { count: unresolvedHighlights }),
        retry: false,
      }
    }
    if (cappedHighlights > 0) {
      const groups = view.highlights ?? []
      return {
        text: t('stage.highlightCapped', {
          shown: groups.reduce((sum, group) => sum + group.globalIds.length, 0),
          total: groups.reduce((sum, group) => sum + (group.total ?? group.globalIds.length), 0),
        }),
        retry: false,
      }
    }
    return null
  }, [captureFailed, copyFailed, elementsError, openedAnother, unresolvedHighlights, cappedHighlights, view.model, view.highlights, model?.filename, t])

  const stageAnnouncement = useMemo(() => {
    if (lookup.error) return t('loadFailed.title')
    if (source.error) return t('viewer.unavailable.title')
    if (viewport.status.phase === 'error') return t('viewer.unavailable.title')
    if (copied) return t('link.copied')
    if (viewport.status.phase === 'parsing') return t('stage.building')
    if (viewport.status.phase === 'downloading') return t('stage.loading')
    if (stageWarning) return stageWarning.text
    if (viewport.status.phase === 'ready') return t('stage.ready')
    return ''
  }, [lookup.error, source.error, viewport.status.phase, copied, stageWarning, t])

  const legendEntries =
    elementsLoading || elementsError !== null
      ? []
      : viewport.highlights.map((highlight) => ({
          status: highlight.status,
          label: highlight.label,
          count: highlight.expressIds.length,
        }))

  const xrayNeedsTarget = viewport.highlights.length === 0 && viewport.selectedExpressId === null

  const selected = useMemo(
    () => (selectedGlobalId ? (elementList.find((element) => element.globalId === selectedGlobalId) ?? null) : null),
    [elementList, selectedGlobalId]
  )

  const askAboutSelected = useMemo(
    () =>
      ask && selected
        ? () => ask({ globalId: selected.globalId, name: selected.name, ifcClass: selected.ifcType, storey: selected.storeyName })
        : null,
    [ask, selected]
  )

  const { visibility, measure, setSection, focus, fit, selectInPlace } = viewport
  const { open: marksOpen, draft: markDraft, capturing, review: markReview, dropDraft, openMark } = marks
  const state = modelViewOf({
    measuring: measure.active,
    walking: viewport.walk.active,
    pending: measure.pending,
    details: toolTab !== null,
    properties: propertiesOpen,
    marks: { open: marksOpen, draft: markDraft !== null || capturing, mark: markReview.selectedId !== null },
    boxed: visibility.boxed != null,
    selected: selectedGlobalId !== null,
  })
  const steps: Record<ModelLayer, () => unknown> = {
    tool: () => (measure.active ? measure.setActive(false) : viewport.walk.setActive(false)),
    details: () => {
      if (check.noting) return markDraft ? dropDraft() : closeMarks()
      if (!check.leaveFinding()) closeTool()
    },
    properties: closeProperties,
    draft: dropDraft,
    mark: () => openMark(null),
    marks: closeMarks,
    box: visibility.clearBox,
    selection: () => setView({ element: undefined }),
  }
  const stepBack = (): boolean => {
    const step = back(state)
    if (!step) return false
    steps[step]()
    return true
  }

  const className = useCallback(
    (ifcType: string): string => {
      const named = namedClass(ifcType)
      return named ? t(`classes.${named}`) : t('classes.other', { type: classTitle(ifcType) })
    },
    [t]
  )
  const classmatesOf = useCallback(
    (element: BimViewerElement) => {
      const expressIds = classmates(elementList, element.ifcType, null)
      return expressIds.length > 1 ? { label: className(element.ifcType), count: expressIds.length, expressIds } : null
    },
    [elementList, className]
  )
  const search = useModelSearch(viewport, handleSelect, focusViewport)
  const boxed = useMemo(() => {
    const element = elementList.find((candidate) => candidate.expressId === viewport.visibility.boxed)
    return element ? t('stage.boxed', { name: elementName(element) }) : null
  }, [elementList, viewport.visibility.boxed, t])
  const isolation = useMemo(() => {
    const shown = isolationOf(elementList, viewport.visibility.isolated, storey)
    if (!shown) return null
    if (shown.kind === 'class') return t('stage.isolatedClass', { class: className(shown.ifcType), count: shown.count })
    if (shown.kind === 'one') return t('stage.isolatedOne', { name: elementName(shown.element) })
    return t('stage.isolatedSome', { count: shown.count })
  }, [elementList, viewport.visibility.isolated, storey, className, t])

  const [menuTarget, setMenuTarget] = useState<ViewerContextTarget | null>(null)
  const menuEntries = useMemo(() => {
    const element = menuTarget?.element ?? null
    const isolated = visibility.isolated
    return modelMenuEntries(
      {
        view: state,
        measurements: measure.measurements.length,
        edited: visibility.edited,
        isolatedAlone: isolated && isolated.size === 1 ? ([...isolated][0] ?? null) : null,
        section: section !== null,
        boxed: visibility.boxed ?? null,
        classmates: element ? classmatesOf(element) : null,
      },
      menuTarget,
      {
        properties: openProperties,
        ask:
          ask && element
            ? () => ask({ globalId: element.globalId, name: element.name, ifcClass: element.ifcType, storey: element.storeyName })
            : null,
        focus,
        isolate: (expressId) => visibility.isolate([expressId]),
        selectMany: (expressIds) => {
          if (element) viewport.picks.select(expressIds, element.expressId)
          focusViewport()
        },
        hide: (expressId) => {
          asOneStep(() => {
            visibility.hide(expressId)
            setView({ element: undefined })
          })
          focusViewport()
        },
        box: (expressId) => {
          visibility.box(expressId)
          if (visibility.boxed !== expressId) focus()
        },
        removeBox: visibility.clearBox,
        cutAt: (atMetres) => setSection({ atMetres: Math.round(atMetres * 100) / 100, flipped: !section?.axis && section?.flipped === true }),
        stopMeasuring: () => measure.setActive(false),
        clearMeasurements: measure.clear,
        showEverything: visibility.showEverything,
        removeSection: () => setSection(null),
        fit,
      },
      t
    )
  }, [menuTarget, state, visibility, viewport.picks, measure, section, classmatesOf, openProperties, ask, focus, asOneStep, setView, focusViewport, setSection, fit, t])
  const onMenuOpenChange = useCallback(
    (open: boolean) => {
      const element = menuTarget?.element
      if (open && element && state.tool === null && element.globalId !== selectedGlobalId) selectInPlace(element)
    },
    [menuTarget, state.tool, selectedGlobalId, selectInPlace]
  )

  return {
    askAboutSelected,
    asOneStep,
    captureFailed,
    check,
    closeProperties,
    closeTool,
    copied,
    copyFailed,
    copyViewLink,
    detail,
    elementList,
    elementsError,
    elementsLoading,
    focusViewport,
    goBack,
    handleSelect,
    history,
    hoverStore,
    legendEntries,
    levels,
    locale,
    lookup,
    marks,
    measureKey,
    measureLabels,
    measures,
    menuEntries,
    isolation,
    boxed,
    className,
    search,
    mode,
    showModel,
    showPlan,
    showStorey,
    cutAboveFloor,
    onMenuOpenChange,
    setMenuTarget,
    model,
    modelId,
    models,
    openOtherModel,
    openProperties,
    openTool,
    projectId,
    propertiesOpen,
    reloadElements,
    section,
    selected,
    selectedGlobalId,
    setView,
    source,
    stageAnnouncement,
    stageRef,
    stageWarning,
    state,
    stepBack,
    storey,
    t,
    toggleMeasure,
    toggleSection,
    toolTab,
    touch,
    view,
    viewport,
    xrayNeedsTarget,
  }
}

export type ModelViewController = ReturnType<typeof useModelViewController>
