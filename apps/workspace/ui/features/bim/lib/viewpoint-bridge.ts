import type { ReactNode } from 'react'
import type { ViewpointInput, ViewpointPin } from '@/lib/annotations/viewpoint-wire'
import type { CapturedViewpoint, RestoredViewpoint, Vec3 } from './viewpoint'

export interface ViewerPin {
  id: string
  world: Vec3 | null
  globalIds: readonly string[]
  /** Where it stands instead of in the elements' middle: at their foot, or on their top but no higher than this. */
  stands?: 'foot' | { onTopBelow: number }
}

export interface SnapshotPlace {
  x: number
  y: number
}

export interface CaptureNotices {
  selectionCut: boolean
  visibilityDropped: boolean
  boxDropped: boolean
  noSnapshot: boolean
}

export interface ViewpointCapture {
  viewpoint: ViewpointInput
  snapshot: Blob | null
  place: SnapshotPlace
  notices: CaptureNotices
}

/** Nothing but props crosses the `next/dynamic` boundary the canvas sits behind. */
export interface ViewerBridge {
  captureNonce: number
  onViewpoint: (capture: ViewpointCapture | null) => void
  restore: { nonce: number; viewpoint: ViewpointInput } | null
  onRestored: (restored: RestoredViewpoint) => void
  pins: readonly ViewerPin[]
  pinNodes: ReactNode
}

const unit = (value: number): number => Math.min(1, Math.max(0, value))

export function snapshotPlace(
  screen: { x: number; y: number } | null,
  size: { width: number; height: number }
): SnapshotPlace {
  if (!screen || size.width <= 0 || size.height <= 0) return { x: 0.5, y: 0.5 }
  const x = screen.x / size.width
  const y = screen.y / size.height
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1)
    return { x: 0.5, y: 0.5 }
  return { x: unit(x), y: unit(y) }
}

/** A cut isolation or a box a viewpoint cannot hold is not the picture the person saw, so the mark shows the whole model and says so. */
export function finalizeCapture(
  captured: CapturedViewpoint,
  extras: { pin: ViewpointPin | null; snapshot: Blob | null; place: SnapshotPlace; boxed: boolean }
): ViewpointCapture {
  const { truncated, ...view } = captured
  const components = truncated.exceptions
    ? { ...view.components, defaultVisibility: true, exceptions: [] }
    : view.components
  return {
    viewpoint: { ...view, components, ...(extras.pin ? { pin: extras.pin } : {}) },
    snapshot: extras.snapshot,
    place: extras.place,
    notices: {
      selectionCut: truncated.selection,
      visibilityDropped: truncated.exceptions,
      boxDropped: extras.boxed,
      noSnapshot: !extras.snapshot,
    },
  }
}

export function firstRestoredSelection(
  selectedGlobalIds: readonly string[],
  expressIdByGlobalId: ReadonlyMap<string, number>
): string | null {
  return selectedGlobalIds.find((globalId) => expressIdByGlobalId.has(globalId)) ?? null
}
