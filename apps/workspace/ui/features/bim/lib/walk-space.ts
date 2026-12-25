import type { MeshData } from '@ifc-lite/geometry'
import type { Vec3 } from './viewpoint'
import { EYE_HEIGHT_METRES, type Pose } from './walk'

export type SolidMesh = Pick<MeshData, 'expressId' | 'ifcType' | 'positions' | 'indices' | 'origin'>

interface Box {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
}

interface Hit {
  distance: number
  nx: number
  nz: number
}

const PASSABLE = /^ifc(door|openingelement|virtualelement|space|annotation|grid|zone)/i
export const STEP_METRES = 0.4
const BODY_RADIUS_METRES = 0.25
const PROBE_HEIGHTS = [0.45, 0.9, 1.4]
const MAX_DROP_METRES = 1.2
const WALKABLE_NORMAL_Y = 0.7
const EPSILON = 1e-7
const NO_ORIGIN: NonNullable<SolidMesh['origin']> = [0, 0, 0]

function boxOf({ positions, origin = NO_ORIGIN }: SolidMesh): Box {
  const box = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity }
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i]! + origin[0]
    const y = positions[i + 1]! + origin[1]
    const z = positions[i + 2]! + origin[2]
    if (x < box.minX) box.minX = x
    if (x > box.maxX) box.maxX = x
    if (y < box.minY) box.minY = y
    if (y > box.maxY) box.maxY = y
    if (z < box.minZ) box.minZ = z
    if (z > box.maxZ) box.maxZ = z
  }
  return box
}

function overlaps(a: Box, b: Box): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY && a.minZ <= b.maxZ && a.maxZ >= b.minZ
}

function forEachTriangle(mesh: SolidMesh, visit: (a: number, b: number, c: number) => void): void {
  const { indices } = mesh
  for (let i = 0; i + 2 < indices.length; i += 3) visit(indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3)
}

/** The solid part of a model a person walks in: walls stop them, floors, landings and treads carry them, doors and spaces let them through. */
export class WalkSpace {
  private readonly meshes: { mesh: SolidMesh; box: Box }[] = []

  constructor(meshes: Iterable<SolidMesh>, private readonly passes: (expressId: number) => boolean = () => false) {
    for (const mesh of meshes) {
      if (mesh.ifcType && PASSABLE.test(mesh.ifcType)) continue
      this.meshes.push({ mesh, box: boxOf(mesh) })
    }
  }

  private near(box: Box): SolidMesh[] {
    return this.meshes.filter((entry) => overlaps(entry.box, box) && !this.passes(entry.mesh.expressId)).map((entry) => entry.mesh)
  }

  floorBelow(x: number, z: number, feetY: number): number | null {
    const top = feetY + STEP_METRES
    const bottom = feetY - MAX_DROP_METRES
    const found: { y: number | null } = { y: null }
    for (const mesh of this.near({ minX: x, maxX: x, minY: bottom, maxY: top, minZ: z, maxZ: z })) {
      const { positions: p, origin: o = NO_ORIGIN } = mesh
      forEachTriangle(mesh, (a, b, c) => {
        const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!
        const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!
        const ny = e1z * e2x - e1x * e2z
        const length = Math.hypot(e1y * e2z - e1z * e2y, ny, e1x * e2y - e1y * e2x)
        if (length < EPSILON || Math.abs(ny) / length < WALKABLE_NORMAL_Y) return
        const px = x - o[0] - p[a]!, pz = z - o[2] - p[a + 2]!
        const u = (px * e2z - pz * e2x) / -ny
        const v = (e1x * pz - e1z * px) / -ny
        if (u < 0 || v < 0 || u + v > 1) return
        const y = o[1] + p[a + 1]! + u * e1y + v * e2y
        if (y <= top && y >= bottom && (found.y === null || y > found.y)) found.y = y
      })
    }
    return found.y
  }

  private firstHit(feet: Vec3, ux: number, uz: number, reach: number): Hit | null {
    const found: { hit: Hit | null } = { hit: null }
    const endX = feet.x + ux * reach
    const endZ = feet.z + uz * reach
    for (const height of PROBE_HEIGHTS) {
      const oy = feet.y + height
      const box = { minX: Math.min(feet.x, endX), maxX: Math.max(feet.x, endX), minY: oy, maxY: oy, minZ: Math.min(feet.z, endZ), maxZ: Math.max(feet.z, endZ) }
      for (const mesh of this.near(box)) {
        const { positions: p, origin: o = NO_ORIGIN } = mesh
        forEachTriangle(mesh, (a, b, c) => {
          const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!
          const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!
          const hx = -uz * e2y, hy = uz * e2x - ux * e2z, hz = ux * e2y
          const det = e1x * hx + e1y * hy + e1z * hz
          if (Math.abs(det) < EPSILON) return
          const sx = feet.x - o[0] - p[a]!, sy = oy - o[1] - p[a + 1]!, sz = feet.z - o[2] - p[a + 2]!
          const u = (sx * hx + sy * hy + sz * hz) / det
          if (u < 0 || u > 1) return
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x
          const v = (ux * qx + uz * qz) / det
          if (v < 0 || u + v > 1) return
          const t = (e2x * qx + e2y * qy + e2z * qz) / det
          if (t < 0 || t > reach || (found.hit && t >= found.hit.distance)) return
          const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x
          const flat = Math.hypot(nx, nz)
          if (flat < EPSILON || Math.abs(ny) / Math.hypot(nx, ny, nz) >= WALKABLE_NORMAL_Y) return
          found.hit = { distance: t, nx: nx / flat, nz: nz / flat }
        })
      }
    }
    return found.hit
  }

  /** How far a step of `dx, dz` from `feet` may go: along a wall it meets, and not at all into a corner. */
  slide(feet: Vec3, dx: number, dz: number): { dx: number; dz: number } {
    const length = Math.hypot(dx, dz)
    if (length < EPSILON) return { dx: 0, dz: 0 }
    const hit = this.firstHit(feet, dx / length, dz / length, length + BODY_RADIUS_METRES)
    if (!hit) return { dx, dz }
    const into = dx * hit.nx + dz * hit.nz
    const along = { dx: dx - hit.nx * into, dz: dz - hit.nz * into }
    const rest = Math.hypot(along.dx, along.dz)
    if (rest < EPSILON || this.firstHit(feet, along.dx / rest, along.dz / rest, rest + BODY_RADIUS_METRES)) return { dx: 0, dz: 0 }
    return along
  }
}

/** Where a step from `from` toward `to` ends: along the walls, on the floor under it, eased up or down a stair by `ease`. */
export function constrained(space: WalkSpace, from: Pose, to: Pose, ease = 1): Pose {
  const feet = { x: from.position.x, y: from.position.y - EYE_HEIGHT_METRES, z: from.position.z }
  const { dx, dz } = space.slide(feet, to.position.x - from.position.x, to.position.z - from.position.z)
  const floor = space.floorBelow(feet.x + dx, feet.z + dz, feet.y)
  const dy = floor === null ? 0 : (floor - feet.y) * Math.min(1, ease)
  const position = { x: from.position.x + dx, y: from.position.y + dy, z: from.position.z + dz }
  return {
    position,
    target: {
      x: position.x + to.target.x - to.position.x,
      y: position.y + to.target.y - to.position.y,
      z: position.z + to.target.z - to.position.z,
    },
  }
}
