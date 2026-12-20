import {
  ifcToViewerAxes,
  renderFrameWorldOffset,
  viewerToIfcAxes,
  type RenderFrameInfo,
} from '@ifc-lite/geometry/world-frame'
import {
  MAX_VIEWPOINT_SELECTION,
  MAX_VISIBILITY_EXCEPTIONS,
  type ClippingPlane,
  type Vec3,
  type ViewpointCamera,
  type ViewpointComponents,
  type ViewpointInput,
} from '@/lib/annotations/viewpoint-wire'
import { frameBox, unionBox } from '@/lib/annotations/view-frame'
import type { BimViewerElement, ViewerVisibility } from './model-index'
import type { BimSection } from './viewer-camera'
import { axisOf, normalOf } from './section-axis'

export type { Vec3, ViewpointCamera, ViewpointInput }

export interface CapturedViewpoint {
  camera: ViewpointCamera
  clippingPlanes: ClippingPlane[]
  components: ViewpointComponents
  truncated: { selection: boolean; exceptions: boolean }
}

/** Render frame (Y up, shifted), radians. `orthoHalfHeight` is `Camera.getOrthoSize()`. */
export interface CameraSnapshot {
  position: Vec3
  target: Vec3
  up: Vec3
  fovRadians: number
  projection: 'perspective' | 'orthographic'
  orthoHalfHeight: number
  aspect: number
}

export interface RenderBounds {
  min: Vec3
  max: Vec3
}

export interface CaptureState {
  camera: CameraSnapshot
  section: BimSection | null
  bounds: RenderBounds | null
  visibility: ViewerVisibility
  selected: ReadonlySet<number>
  frame: RenderFrameInfo | null
  elementsByExpressId: ReadonlyMap<number, Pick<BimViewerElement, 'globalId'>>
}

export interface ViewpointCameraTarget {
  setPosition(x: number, y: number, z: number): void
  setTarget(x: number, y: number, z: number): void
  setUp(x: number, y: number, z: number): void
  setFOV(fov: number): void
  setProjectionMode(mode: 'perspective' | 'orthographic'): void
  setOrthoSize(size: number): void
  getDistance(): number
}

export interface RestoreContext {
  frame: RenderFrameInfo | null
  expressIdByGlobalId: ReadonlyMap<string, number>
  boxOf?: (expressId: number) => RenderBounds | null
  aspect?: number
}

export interface RestoredViewpoint {
  missing: number
  section: BimSection | null
  visibility: ViewerVisibility
  selected: ReadonlySet<number>
  ignoredPlanes: number
  framed: boolean
}

const clean = (n: number): number => n + 0
const cleanVec = (v: Vec3): Vec3 => ({ x: clean(v.x), y: clean(v.y), z: clean(v.z) })
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z

function normalize(v: Vec3, fallback: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z)
  if (!Number.isFinite(length) || length < 1e-9) return fallback
  return cleanVec({ x: v.x / length, y: v.y / length, z: v.z / length })
}

export function worldPoint(point: Vec3, frame: RenderFrameInfo | null): Vec3 {
  const local = viewerToIfcAxes(point)
  const offset = renderFrameWorldOffset(frame)
  return cleanVec({ x: local.x + offset.x, y: local.y + offset.y, z: local.z + offset.z })
}

export function renderPoint(point: Vec3, frame: RenderFrameInfo | null): Vec3 {
  const offset = renderFrameWorldOffset(frame)
  return cleanVec(
    ifcToViewerAxes({ x: point.x - offset.x, y: point.y - offset.y, z: point.z - offset.z })
  )
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))

function globalIdsOf(
  expressIds: Iterable<number>,
  index: CaptureState['elementsByExpressId']
): string[] {
  const out = new Set<string>()
  for (const id of expressIds) {
    const element = index.get(id)
    if (element) out.add(element.globalId)
  }
  return [...out]
}

/** The wire refuses an up parallel to the direction, which a plan view looking straight down has. */
function upAcross(up: Vec3, direction: Vec3): Vec3 {
  const along = dot(up, direction)
  const across = {
    x: up.x - along * direction.x,
    y: up.y - along * direction.y,
    z: up.z - along * direction.z,
  }
  const north = { x: 0, y: 1, z: 0 }
  const fallback = Math.abs(direction.y) > 0.9 ? { x: 0, y: 0, z: 1 } : north
  if (Math.hypot(across.x, across.y, across.z) < 1e-6) return upAcross(fallback, direction)
  return normalize(across, fallback)
}

function captureCamera(state: CaptureState): ViewpointCamera {
  const { camera, frame } = state
  const position = worldPoint(camera.position, frame)
  const target = worldPoint(camera.target, frame)
  const direction = normalize(
    { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z },
    { x: 0, y: 1, z: 0 }
  )
  const up = upAcross(normalize(viewerToIfcAxes(camera.up), { x: 0, y: 0, z: 1 }), direction)
  const aspectRatio = clamp(Number.isFinite(camera.aspect) ? camera.aspect : 1, 0.1, 10)
  if (camera.projection === 'orthographic') {
    return {
      type: 'orthographic',
      position,
      direction,
      up,
      viewToWorldScale: Math.max(2 * camera.orthoHalfHeight, 1e-3),
      aspectRatio,
    }
  }
  return {
    type: 'perspective',
    position,
    direction,
    up,
    fieldOfView: clamp((camera.fovRadians * 180) / Math.PI, 1, 179),
    aspectRatio,
  }
}

/** The viewer's cut hides what lies above it; BCF points a plane's direction at the hidden half. */
function captureSection(state: CaptureState): ClippingPlane[] {
  const { section, bounds, frame } = state
  if (!section) return []
  const centre = bounds
    ? { x: (bounds.min.x + bounds.max.x) / 2, y: 0, z: (bounds.min.z + bounds.max.z) / 2 }
    : { x: 0, y: 0, z: 0 }
  const axis = axisOf(section)
  const [nx, ny, nz] = normalOf(axis).map((n) => (section.flipped ? -n : n))
  return [
    {
      location: worldPoint({ ...centre, [axis]: section.atMetres }, frame),
      direction: cleanVec(viewerToIfcAxes({ x: nx ?? 0, y: ny ?? 0, z: nz ?? 0 })),
    },
  ]
}

export function captureViewpoint(state: CaptureState): CapturedViewpoint {
  const { visibility, elementsByExpressId } = state
  const isolated = visibility.isolated
  const exceptionIds = isolated
    ? [...isolated].filter((id) => !visibility.hidden.has(id))
    : [...visibility.hidden]
  const selection = globalIdsOf(state.selected, elementsByExpressId)
  const exceptions = globalIdsOf(exceptionIds, elementsByExpressId)
  return {
    camera: captureCamera(state),
    clippingPlanes: captureSection(state),
    components: {
      selection: selection.slice(0, MAX_VIEWPOINT_SELECTION),
      defaultVisibility: isolated === null,
      exceptions: exceptions.slice(0, MAX_VISIBILITY_EXCEPTIONS),
      coloring: [],
    },
    truncated: {
      selection: selection.length > MAX_VIEWPOINT_SELECTION,
      exceptions: exceptions.length > MAX_VISIBILITY_EXCEPTIONS,
    },
  }
}

const HORIZONTAL = 0.999

function serverFramedCamera(selected: ReadonlySet<number>, context: RestoreContext): { camera: ViewpointCamera; center: Vec3 } | null {
  const { boxOf, frame } = context
  if (!boxOf) return null
  const box = unionBox(
    [...selected].map((id) => {
      const render = boxOf(id)
      if (!render) return null
      const a = worldPoint(render.min, frame)
      const b = worldPoint(render.max, frame)
      return {
        min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
        max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) },
      }
    })
  )
  if (!box) return null
  const center = { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 }
  return { camera: frameBox(box, context.aspect), center }
}

function applyCamera(view: ViewpointCamera, camera: ViewpointCameraTarget, frame: RenderFrameInfo | null, reach: number): void {
  camera.setProjectionMode(view.type)
  const position = renderPoint(view.position, frame)
  const forward = ifcToViewerAxes(normalize(view.direction, { x: 0, y: 1, z: 0 }))
  const up = ifcToViewerAxes(normalize(view.up, { x: 0, y: 0, z: 1 }))
  camera.setPosition(position.x, position.y, position.z)
  camera.setTarget(
    clean(position.x + forward.x * reach),
    clean(position.y + forward.y * reach),
    clean(position.z + forward.z * reach)
  )
  camera.setUp(up.x, up.y, up.z)
  if (view.type === 'perspective') camera.setFOV((view.fieldOfView * Math.PI) / 180)
  else camera.setOrthoSize(view.viewToWorldScale / 2)
}

export function restoreViewpoint(
  viewpoint: ViewpointInput,
  camera: ViewpointCameraTarget,
  context: RestoreContext
): RestoredViewpoint {
  const { frame, expressIdByGlobalId } = context

  const unresolved = new Set<string>()
  const resolve = (globalIds: readonly string[]): Set<number> => {
    const out = new Set<number>()
    for (const globalId of globalIds) {
      const id = expressIdByGlobalId.get(globalId)
      if (id === undefined) unresolved.add(globalId)
      else out.add(id)
    }
    return out
  }
  const components = viewpoint.components ?? {
    selection: [],
    defaultVisibility: true,
    exceptions: [],
    coloring: [],
  }
  const selected = resolve(components.selection)
  const exceptions = resolve(components.exceptions)

  const stored = viewpoint.camera ?? null
  const framed = stored ? null : serverFramedCamera(selected, context)
  if (stored) {
    const distance = camera.getDistance()
    applyCamera(stored, camera, frame, Number.isFinite(distance) && distance > 0 ? distance : 10)
  } else if (framed) {
    const { position } = framed.camera
    const reach = Math.hypot(framed.center.x - position.x, framed.center.y - position.y, framed.center.z - position.z)
    applyCamera(framed.camera, camera, frame, reach)
  }

  let section: BimSection | null = null
  let ignoredPlanes = 0
  for (const plane of viewpoint.clippingPlanes ?? []) {
    const d = ifcToViewerAxes(normalize(plane.direction, { x: 0, y: 0, z: 0 }))
    const axis = (['y', 'x', 'z'] as const).find((name) => Math.abs(d[name]) > HORIZONTAL)
    if (section === null && axis) {
      const atMetres = clean(renderPoint(plane.location, frame)[axis])
      section = axis === 'y' ? { atMetres, flipped: d.y < 0 } : { atMetres, flipped: d[axis] < 0, axis }
    } else ignoredPlanes += 1
  }

  return {
    missing: unresolved.size,
    section,
    visibility:
      components.defaultVisibility || exceptions.size === 0
        ? { hidden: components.defaultVisibility ? exceptions : new Set(), isolated: null }
        : { hidden: new Set(), isolated: exceptions },
    selected,
    ignoredPlanes,
    framed: framed !== null,
  }
}
