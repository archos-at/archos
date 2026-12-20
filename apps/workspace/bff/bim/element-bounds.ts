import { renderFrameWorldOffset, viewerToIfcAxes } from '@ifc-lite/geometry/world-frame'
import type { WorldBox } from '@/lib/annotations/view-frame'
import type { ElementBounds } from './types'

export const boundsBox = (bounds: ElementBounds): WorldBox => ({
  min: { x: bounds[0], y: bounds[1], z: bounds[2] },
  max: { x: bounds[3], y: bounds[4], z: bounds[5] },
})

interface RenderBox {
  min: [number, number, number]
  max: [number, number, number]
}

interface KernelMesh {
  expressId: number
  positions: ArrayLike<number>
  origin?: [number, number, number]
  geometryClass?: number
}

const TYPE_TEMPLATE_DRAWN_ONLY_THROUGH_ITS_OCCURRENCES = 2

function grow(boxes: Map<number, RenderBox>, mesh: KernelMesh): void {
  if ((mesh.geometryClass ?? 0) === TYPE_TEMPLATE_DRAWN_ONLY_THROUGH_ITS_OCCURRENCES) return
  const { expressId, positions } = mesh
  const [ox, oy, oz] = mesh.origin ?? [0, 0, 0]
  let box = boxes.get(expressId)
  for (let at = 0; at + 2 < positions.length; at += 3) {
    const x = ox + positions[at]
    const y = oy + positions[at + 1]
    const z = oz + positions[at + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    if (!box) {
      box = { min: [x, y, z], max: [x, y, z] }
      boxes.set(expressId, box)
      continue
    }
    if (x < box.min[0]) box.min[0] = x
    if (y < box.min[1]) box.min[1] = y
    if (z < box.min[2]) box.min[2] = z
    if (x > box.max[0]) box.max[0] = x
    if (y > box.max[1]) box.max[1] = y
    if (z > box.max[2]) box.max[2] = z
  }
}

const round = (n: number): number => Math.round(n * 1000) / 1000 + 0

/** Each element's box in IFC world metres, from the kernel the viewer draws with: taken in its shifted, Y-up render frame and turned back into the file's Z-up world. */
export async function readElementBounds(source: Uint8Array): Promise<Map<number, ElementBounds>> {
  const { GeometryProcessor } = await import('@ifc-lite/geometry')
  const processor = new GeometryProcessor()
  await processor.init()
  const boxes = new Map<number, RenderBox>()
  let frame: { originShift?: { x: number; y: number; z: number } | null; wasmRtcOffset?: { x: number; y: number; z: number } | null } | null = null
  try {
    for await (const event of processor.processAdaptive(source)) {
      if (event.type === 'batch') {
        for (const mesh of event.meshes) grow(boxes, mesh)
        if (event.coordinateInfo) frame = event.coordinateInfo
      } else if (event.type === 'complete') {
        frame = event.coordinateInfo
      }
    }
  } finally {
    processor.dispose()
  }
  const offset = renderFrameWorldOffset(frame)
  const out = new Map<number, ElementBounds>()
  for (const [expressId, box] of boxes) {
    const a = viewerToIfcAxes({ x: box.min[0], y: box.min[1], z: box.min[2] })
    const b = viewerToIfcAxes({ x: box.max[0], y: box.max[1], z: box.max[2] })
    out.set(expressId, [
      round(Math.min(a.x, b.x) + offset.x),
      round(Math.min(a.y, b.y) + offset.y),
      round(Math.min(a.z, b.z) + offset.z),
      round(Math.max(a.x, b.x) + offset.x),
      round(Math.max(a.y, b.y) + offset.y),
      round(Math.max(a.z, b.z) + offset.z),
    ])
  }
  return out
}
