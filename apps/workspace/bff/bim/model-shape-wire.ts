import { z } from 'zod'

export const SHAPE_FORMAT = 1

const box = z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])

const shapeHeaderSchema = z.object({
  part: z.number(),
  parts: z.number(),
  /** Elements no part holds: the smallest ones of a model too large to draw, and any too large by itself. */
  leftOut: z.number(),
  whole: box,
  storeys: z.array(z.object({ name: z.string(), floor: z.number() })),
  box,
  elements: z.array(
    z.object({ globalId: z.string().nullable(), ifcType: z.string(), name: z.string().optional(), storey: z.string().optional(), glass: z.literal(true).optional(), box }),
  ),
  vertices: z.number(),
  indices: z.number(),
  edges: z.number(),
})
export type ShapeHeader = z.infer<typeof shapeHeaderSchema>
export type ShapeElement = ShapeHeader['elements'][number]
export type ShapeStorey = ShapeHeader['storeys'][number]

export interface ShapePart extends ShapeHeader {
  /** Per vertex: x, y, z as 65535ths of `box`, and the element's place in `elements`. Metres, y up. */
  corners: Uint16Array
  triangles: Uint32Array
  lines: Uint32Array
}

export function readShapePart(bytes: Uint8Array): ShapePart {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const view = new DataView(buffer)
  if (view.getUint32(0, true) !== SHAPE_FORMAT) throw new Error('This model shape is of another format')
  const length = view.getUint32(4, true)
  const header = shapeHeaderSchema.parse(JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))))
  const corners = 8 + length
  const triangles = corners + header.vertices * 8
  return {
    ...header,
    corners: new Uint16Array(buffer, corners, header.vertices * 4),
    triangles: new Uint32Array(buffer, triangles, header.indices),
    lines: new Uint32Array(buffer, triangles + header.indices * 4, header.edges),
  }
}

export const modelShapeQuerySchema = z.object({
  part: z.coerce.number().int().min(1).optional().describe('Which part, from 1 (the default); the first part names how many there are.'),
})
