'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import { FindingDots } from '../components/finding-dots'
import { ModelPins } from '../components/model-pins'
import { checkCamera, checkCut, coloured, type CheckFinding } from '../lib/check-stage'
import type { BimHighlightStatus } from '../lib/model-index'
import { withModelView, type BimModelView } from '../lib/model-link'
import type { ViewerBridge, ViewerPin } from '../lib/viewpoint-bridge'
import type { ModelMarks } from './use-model-marks'

export interface ModelCheckOptions {
  documentId: string | null
  open: boolean
  view: BimModelView
  viewRef: RefObject<BimModelView>
  showView: (view: BimModelView) => void
  floorOf: (storey: string | null) => number | null
  fit: () => void
  marks: ModelMarks
}

export interface CheckStage {
  active: CheckFinding | null
  pointed: string | null
  point: (globalId: string | null) => void
  show: (findings: readonly CheckFinding[], chosen: string | null) => void
  noted: ReadonlyMap<string, AnnotationView>
  annotate: ((finding: CheckFinding) => void) | null
  openNote: (annotationId: string) => void
}

export const NO_STAGE: CheckStage = {
  active: null,
  pointed: null,
  point: () => {},
  show: () => {},
  noted: new Map(),
  annotate: null,
  openNote: () => {},
}

const NONE: readonly CheckFinding[] = []
const pinId = (globalId: string): string => `finding:${globalId}`

const TINT_IN_MODEL: Record<BimHighlightStatus, BimHighlightStatus> = { fail: 'fail', warning: 'info', info: 'info', pass: 'pass' }

const grouped = (findings: readonly CheckFinding[]): BimModelView['highlights'] => {
  const groups = (['fail', 'info', 'pass'] as const).map((status: BimHighlightStatus) => ({
    status,
    globalIds: findings.filter((finding) => TINT_IN_MODEL[finding.status] === status).map(({ globalId }) => globalId),
  }))
  const filled = groups.filter(({ globalIds }) => globalIds.length > 0)
  return filled.length > 0 ? filled : undefined
}

/** With one finding chosen the building is cut open at its floor, so only what stands on that floor is seen with it. */
function besideChosen(findings: readonly CheckFinding[], chosen: CheckFinding | null, floorOf: ModelCheckOptions['floorOf']): readonly CheckFinding[] {
  const floor = chosen ? floorOf(chosen.storeyName) : null
  return floor === null ? findings : findings.filter(({ storeyName }) => floorOf(storeyName) === floor)
}

/** The requirement check's own stage: it takes the view over while it is open and hands it back as it was. */
export function useModelCheck({ documentId, open, view, viewRef, showView, floorOf, fit, marks }: ModelCheckOptions) {
  const [findings, setFindings] = useState(NONE)
  const [pointed, setPointed] = useState<string | null>(null)
  const [handing, setHanding] = useState(false)
  const before = useRef<BimModelView | null>(null)

  const wasOpen = useRef(false)
  const checked = useRef(documentId)
  useLayoutEffect(() => {
    if (checked.current !== documentId) {
      checked.current = documentId
      wasOpen.current = false
      before.current = null
      setFindings(NONE)
      setPointed(null)
      setHanding(false)
    }
    if (open === wasOpen.current) return
    wasOpen.current = open
    if (open) {
      before.current = withModelView(viewRef.current, { tab: undefined })
      return
    }
    setFindings(NONE)
    setPointed(null)
    setHanding(false)
    if (before.current) {
      showView(withModelView(before.current, { tab: viewRef.current.tab }))
      fit()
    }
    before.current = null
  }, [documentId, open, viewRef, showView, fit])

  const show = useCallback(
    (next: readonly CheckFinding[], chosen: string | null) => {
      const one = next.find(({ globalId }) => globalId === chosen)
      const cut = checkCut(one ? [one] : next, floorOf)
      setFindings(next)
      setPointed(null)
      showView(
        withModelView(viewRef.current, {
          element: one?.globalId,
          storey: undefined,
          highlights: grouped(coloured(besideChosen(next, one ?? null, floorOf))),
          xray: next.length > 0 && cut === null ? true : undefined,
          camera: checkCamera(cut),
        }),
      )
      if (!one) fit()
    },
    [floorOf, viewRef, showView, fit],
  )

  const { capturing, draft, notice, startMark, close: closeMarks, openMark } = marks
  useEffect(() => {
    if (!handing || capturing || draft) return
    setHanding(false)
    if (notice?.kind !== 'captureFailed') closeMarks()
  }, [handing, capturing, draft, notice, closeMarks])
  const canAnnotate = marks.available && marks.review.canAnnotate && marks.canCapture
  const annotate = useMemo(
    () =>
      canAnnotate
        ? (finding: CheckFinding) => {
            if (viewRef.current.element !== finding.globalId) return
            setHanding(true)
            startMark(finding.note)
          }
        : null,
    [canAnnotate, startMark, viewRef],
  )

  const active = findings.find(({ globalId }) => globalId === view.element) ?? null
  const stage = useMemo<CheckStage>(
    () => ({ active, pointed, point: setPointed, show, noted: marks.byElement, annotate, openNote: openMark }),
    [active, pointed, show, marks.byElement, annotate, openMark],
  )

  const seen = useMemo(() => besideChosen(findings, active, floorOf).filter((finding) => finding.dotted || finding === active), [findings, active, floorOf])
  const pins = useMemo(() => seen.map(({ globalId }) => ({ id: pinId(globalId), world: null, globalIds: [globalId], stands: 'top' as const })), [seen])
  const shared = marks.bridge
  const noted = marks.byElement
  /** A person's own mark on a finding keeps clear of the number on its top, and is left out while its storey is cut away. */
  const besidePins = useMemo(() => {
    const elementOf = new Map([...noted].map(([globalId, note]) => [note.id, globalId]))
    const inView = new Set(besideChosen(findings, active, floorOf).map(({ globalId }) => globalId))
    const cutAway = new Set(findings.map(({ globalId }) => globalId).filter((globalId) => !inView.has(globalId)))
    return (shared?.pins ?? []).flatMap((pin): readonly ViewerPin[] => {
      const globalId = elementOf.get(pin.id)
      if (globalId === undefined) return [pin]
      return cutAway.has(globalId) ? [] : [{ id: pin.id, world: null, globalIds: [globalId], stands: 'foot' }]
    })
  }, [shared?.pins, noted, findings, active, floorOf])
  const bridge = useMemo<ViewerBridge | undefined>(() => {
    if (!shared || seen.length === 0) return shared
    return {
      ...shared,
      pins: [...pins, ...besidePins],
      pinNodes: (
        <>
          <FindingDots
            dots={seen.map((finding) => ({
              pin: pinId(finding.globalId),
              number: finding.number,
              words: finding.words,
              quiet: finding.status !== 'fail',
              chosen: finding === active,
              open: finding.globalId === (pointed ?? active?.globalId),
              press: () => show(findings, finding.globalId),
              point: (on) => setPointed(on ? finding.globalId : null),
            }))}
          />
          <ModelPins marks={marks.marks} pins={besidePins} selectedId={marks.review.selectedId} onOpen={openMark} numbered={false} />
        </>
      ),
    }
  }, [shared, pins, besidePins, seen, findings, active, pointed, show, marks.marks, marks.review.selectedId, openMark])

  const leaveFinding = useCallback((): boolean => {
    if (!open || active === null) return false
    show(findings, null)
    return true
  }, [open, active, findings, show])

  return { stage, bridge, leaveFinding, noting: open && marks.open }
}
