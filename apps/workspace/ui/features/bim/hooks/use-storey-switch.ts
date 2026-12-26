import { useCallback, useMemo } from 'react'
import type { BimModelView } from '../lib/model-link'
import {
  everyStorey,
  groundLevel,
  heightAboveFloor,
  levelNamed,
  modelBehind,
  openingPlan,
  planCamera,
  type StoreyView,
} from '../lib/plan-mode'
import type { StageLevel } from '../lib/stage-model'
import { cutOverFloor, type BimViewerCameraState } from '../lib/viewer-camera'
import type { ModelViewport } from './use-model-viewport'

export function useStoreySwitch({
  levels,
  storey,
  viewport,
  setView,
  asOneStep,
}: {
  levels: readonly StageLevel[]
  storey: string | null
  viewport: ModelViewport
  setView: (patch: Partial<BimModelView>) => void
  asOneStep: (steps: () => void) => void
}) {
  const storeyBase = viewport.bounds?.storeyBaseMetres ?? 0
  const floorOf = useCallback(
    (name: string | null): number | null => {
      const elevation = levelNamed(levels, name)?.elevation ?? null
      return elevation === null ? null : elevation + storeyBase
    },
    [levels, storeyBase]
  )
  const opening = useMemo(() => openingPlan(levels, floorOf), [levels, floorOf])

  const cutFollowing = useCallback(
    (camera: BimViewerCameraState, to: string): BimViewerCameraState => {
      const floor = floorOf(to)
      if (!camera.section || camera.section.axis || floor === null) return camera
      const above = heightAboveFloor(camera.section, floorOf(storey)) ?? undefined
      return { ...camera, section: { ...camera.section, atMetres: cutOverFloor(floor, above) } }
    },
    [floorOf, storey]
  )

  const showStorey = useCallback(
    (name: string | null) => {
      const camera = viewport.camera
      const next = name === null ? everyStorey(camera) : cutFollowing(camera, name)
      setView({ storey: name ?? undefined, element: undefined, ...(next === camera ? {} : { camera: next }) })
    },
    [viewport.camera, cutFollowing, setView]
  )

  const turnTo = useCallback(
    (next: StoreyView) =>
      asOneStep(() => {
        if (next.storey !== storey) setView({ storey: next.storey ?? undefined })
        viewport.applyCamera(next.camera)
      }),
    [storey, viewport, asOneStep, setView]
  )
  const showPlan = useCallback(() => {
    const name = floorOf(storey) === null ? groundLevel(levels) : storey
    const floor = floorOf(name)
    const above = heightAboveFloor(viewport.camera.section, floorOf(storey)) ?? undefined
    const atMetres = floor === null ? viewport.defaultCut(null) : cutOverFloor(floor, above)
    turnTo({ storey: name, camera: planCamera(atMetres) })
  }, [storey, levels, floorOf, viewport, turnTo])
  const showModel = useCallback(
    () => turnTo(modelBehind({ storey, camera: viewport.camera }, opening)),
    [storey, viewport, opening, turnTo]
  )

  const cutAboveFloor = heightAboveFloor(viewport.section, floorOf(storey))
  const cutAboveZero = heightAboveFloor(viewport.section, storeyBase)
  return { cutAboveFloor, cutAboveZero, floorOf, opening, showStorey, showPlan, showModel }
}
