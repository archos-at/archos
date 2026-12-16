import { useCallback, useEffect, useRef, useState } from 'react'
import { cameraMoveDuration } from '../lib/reduced-motion'
import { EYE_HEIGHT_METRES, floorAt, lookedAround, standingOn, walked, walkFrame, walkKeys, walksWith, WALK_FOV_RADIANS, type Pose } from '../lib/walk'
import type { Vec3 } from '../lib/viewpoint'
import { constrained, WalkSpace, type SolidMesh } from '../lib/walk-space'
import type { CameraLike, RendererLike } from '../components/ifc-viewer-canvas-helpers'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'

const WHEEL_METRES_PER_PIXEL = 0.005

interface Before extends Pose {
  fov: number
  lensShift: { x: number; y: number }
}

function poseOf(camera: CameraLike): Pose {
  return { position: camera.getPosition(), target: camera.getTarget() }
}

function spaceOf(renderer: RendererLike, passes: (expressId: number) => boolean): WalkSpace {
  const meshes: SolidMesh[] = []
  renderer.getScene().forEachMeshData((mesh) => meshes.push(mesh))
  return new WalkSpace(meshes, passes)
}

function place(camera: CameraLike, { position, target }: Pose): void {
  camera.setPosition(position.x, position.y, position.z)
  camera.setTarget(target.x, target.y, target.z)
}

export function useIfcViewerWalk(viewer: IfcViewerState & IfcViewerFrame) {
  const { walking, onWalkStandRef, planarRef, rendererRef, canvasRef, isolatedRef, hiddenPickOption, requestFrame, runCameraLoop } = viewer
  const walkingRef = useRef(walking)
  walkingRef.current = walking
  const [standing, setStanding] = useState(false)
  const standingRef = useRef(false)
  const beforeRef = useRef<Before | null>(null)
  const heldRef = useRef(new Set<string>())
  const runRef = useRef(false)
  const loopRef = useRef<{ frame: number; at: number } | null>(null)
  const spaceRef = useRef<WalkSpace | null>(null)

  const stand = useCallback((next: boolean) => {
    standingRef.current = next
    setStanding(next)
    onWalkStandRef.current?.(next)
  }, [onWalkStandRef])

  const stopLoop = useCallback(() => {
    if (loopRef.current) cancelAnimationFrame(loopRef.current.frame)
    loopRef.current = null
  }, [])

  const release = useCallback(() => {
    heldRef.current.clear()
    stopLoop()
  }, [stopLoop])

  useEffect(() => {
    const camera = rendererRef.current?.getCamera()
    if (walking) {
      beforeRef.current = null
      return
    }
    release()
    spaceRef.current = null
    const before = beforeRef.current
    beforeRef.current = null
    if (!standingRef.current) return
    stand(false)
    if (!camera || !before) return
    camera.setFOV(before.fov)
    camera.setLensShift(before.lensShift.x, before.lensShift.y)
    if (planarRef.current) return
    void camera.animateTo(before.position, before.target, cameraMoveDuration())
    runCameraLoop()
  }, [walking, rendererRef, planarRef, release, stand, runCameraLoop])

  useEffect(() => release, [release])

  const standAt = useCallback((clientX: number, clientY: number): boolean => {
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    if (!renderer?.raycastScene || !canvas) return false
    const rect = canvas.getBoundingClientRect()
    let hit: { point: Vec3; normal: Vec3 } | null = null
    try {
      hit = renderer.raycastScene(clientX - rect.left, clientY - rect.top, { isolatedIds: isolatedRef.current, ...hiddenPickOption() })?.intersection ?? null
    } catch {
      hit = null
    }
    const floor = floorAt(hit)
    if (!floor) return false
    const camera = renderer.getCamera()
    camera.stopInertia()
    if (!standingRef.current) {
      beforeRef.current = { ...poseOf(camera), fov: camera.getFOV(), lensShift: camera.getLensShift() }
      camera.setLensShift(0, 0)
      camera.setFOV(WALK_FOV_RADIANS)
      camera.setUp(0, 1, 0)
      spaceRef.current = spaceOf(renderer, (expressId) => {
        const isolated = isolatedRef.current
        return Boolean(hiddenPickOption().hiddenIds?.has(expressId) || (isolated && !isolated.has(expressId)))
      })
      stand(true)
    }
    const pose = standingOn(floor, poseOf(camera), camera.getUp())
    void camera.animateTo(pose.position, pose.target, cameraMoveDuration())
    runCameraLoop()
    return true
  }, [rendererRef, canvasRef, isolatedRef, hiddenPickOption, stand, runCameraLoop])

  const standAtPlan = useCallback((x: number, z: number): boolean => {
    const camera = rendererRef.current?.getCamera()
    const space = spaceRef.current
    if (!camera || !space || !standingRef.current) return false
    const from = poseOf(camera)
    const floor = space.floorBelow(x, z, from.position.y - EYE_HEIGHT_METRES)
    if (floor === null) return false
    camera.stopInertia()
    const shift = { x: x - from.position.x, y: floor + EYE_HEIGHT_METRES - from.position.y, z: z - from.position.z }
    const at = (point: Vec3) => ({ x: point.x + shift.x, y: point.y + shift.y, z: point.z + shift.z })
    void camera.animateTo(at(from.position), at(from.target), cameraMoveDuration())
    runCameraLoop()
    return true
  }, [rendererRef, runCameraLoop])

  const move = useCallback((next: (pose: Pose) => Pose, ease?: number) => {
    const camera = rendererRef.current?.getCamera()
    if (!camera || !standingRef.current) return
    const from = poseOf(camera)
    const space = spaceRef.current
    place(camera, ease === undefined || !space ? next(from) : constrained(space, from, next(from), ease))
    requestFrame()
  }, [rendererRef, requestFrame])

  const tick = useCallback((now: number) => {
    const loop = loopRef.current
    if (!loop) return
    const keys = walkKeys(heldRef.current)
    if (keys.forward === 0 && keys.right === 0 && keys.turn === 0) {
      loopRef.current = null
      return
    }
    const seconds = (now - loop.at) / 1000
    move((pose) => walkFrame(pose, keys, seconds, runRef.current), seconds * 12)
    loopRef.current = { frame: requestAnimationFrame(tick), at: now }
  }, [move])

  const lookBy = useCallback((dx: number, dy: number) => move((pose) => lookedAround(pose, dx, dy)), [move])

  const stepBy = useCallback((deltaY: number) => move((pose) => walked(pose, -deltaY * WHEEL_METRES_PER_PIXEL, 0), 1), [move])

  const walkKeyDown = useCallback((event: React.KeyboardEvent<HTMLCanvasElement>): boolean => {
    runRef.current = event.shiftKey
    if (!standingRef.current || event.metaKey || event.ctrlKey || event.altKey || !walksWith(event.key)) return false
    event.preventDefault()
    heldRef.current.add(event.key.toLowerCase())
    if (!loopRef.current) {
      const at = performance.now()
      loopRef.current = { frame: requestAnimationFrame(tick), at }
    }
    return true
  }, [tick])

  const handleKeyUp = useCallback((event: React.KeyboardEvent<HTMLCanvasElement>) => {
    heldRef.current.delete(event.key.toLowerCase())
    runRef.current = event.shiftKey
  }, [])

  return { walkingRef, standing, standingRef, standAt, standAtPlan, lookBy, stepBy, walkKeyDown, handleKeyUp, handleBlur: release }
}

export type IfcViewerWalk = ReturnType<typeof useIfcViewerWalk>
