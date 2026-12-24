// @disk-inputs: ../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { bound, meshesOf, partsOf, shapeParts, unpacked } from './model-shape'
import { drawModel, type Picture } from './model-picture'
import { sceneOf, withoutStrays, type Box } from './model-picture-scene'
import { readShapePart, type ShapeElement, type ShapePart } from './model-shape-wire'

const HOUSE = join(process.cwd(), '../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc')
const SIZE = { width: 160, height: 90 }

const FACES = [
  [0, 1, 3, 2],
  [4, 6, 7, 5],
  [0, 4, 5, 1],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 5, 7, 3],
]

interface Block {
  ifcType: string
  box: Box
  glass?: true
}

const blockAt = (x: number, z: number, size: number, ifcType = 'IfcWall'): Block => ({ ifcType, box: [x, 0, z, x + size, size, z + size] })

/** A model of upright boxes, one per element. */
function modelOf(blocks: readonly Block[]): ShapePart {
  const whole = blocks.reduce<Box>(
    (all, { box }) => [Math.min(all[0], box[0]), Math.min(all[1], box[1]), Math.min(all[2], box[2]), Math.max(all[3], box[3]), Math.max(all[4], box[4]), Math.max(all[5], box[5])],
    [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
  )
  const step = (value: number, axis: 0 | 1 | 2) => Math.round(((value - whole[axis]) / (whole[(axis + 3) as 3 | 4 | 5] - whole[axis])) * 65_535)
  const corners: number[] = []
  const triangles: number[] = []
  const lines: number[] = []
  blocks.forEach(({ box }, slot) => {
    const first = slot * 8
    for (let corner = 0; corner < 8; corner += 1) {
      corners.push(step(box[corner & 1 ? 3 : 0], 0), step(box[corner & 2 ? 4 : 1], 1), step(box[corner & 4 ? 5 : 2], 2), slot)
      for (const bit of [1, 2, 4]) if (!(corner & bit)) lines.push(first + corner, first + (corner | bit))
    }
    for (const [a, b, c, d] of FACES) triangles.push(first + a!, first + b!, first + c!, first + a!, first + c!, first + d!)
  })
  const elements = blocks.map((block, slot): Partial<ShapeElement> => ({ globalId: `block-${slot}`, ifcType: block.ifcType, box: block.box, glass: block.glass }))
  return {
    parts: 1,
    whole,
    box: whole,
    storeys: [],
    elements: elements as ShapeElement[],
    vertices: blocks.length * 8,
    corners: Uint16Array.from(corners),
    triangles: Uint32Array.from(triangles),
    lines: Uint32Array.from(lines),
  } as unknown as ShapePart
}

/** The share of the picture that is drawn on, and where: as shares of its width and height. */
function drawnIn({ width, height, rgba }: Picture) {
  let solid = 0
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    if (rgba[pixel * 4 + 3]! < 250) continue
    const x = pixel % width
    const y = Math.floor(pixel / width)
    solid += 1
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { share: solid / (width * height), left: left / width, right: right / width, top: top / height, bottom: bottom / height }
}

const alphaAt = ({ width, rgba }: Picture, x: number, y: number) => rgba[(y * width + x) * 4 + 3]!

describe('a building’s picture', () => {
  let picture: Picture

  beforeAll(async () => {
    const source = readFileSync(HOUSE)
    const { extractIfcModel } = await import('./extract')
    const index = await extractIfcModel(new Uint8Array(source).buffer, 'house.ifc', { elementLimit: 5_000 })
    const file = bound(shapeParts(await meshesOf(new Uint8Array(source)), new Map(index.elements.map((element) => [element.expressId, element]))))
    const drawn = drawModel(partsOf(file).map((part) => readShapePart(unpacked(part))), SIZE)
    if (!drawn) throw new Error('the house was not drawn')
    picture = drawn
  })

  it('is drawn at twice the size asked for', () => {
    expect([picture.width, picture.height]).toEqual([SIZE.width * 2, SIZE.height * 2])
    expect(picture.rgba).toHaveLength(picture.width * picture.height * 4)
  })

  it('fills the picture without being cut by its edges', () => {
    const { share, left, right, top, bottom } = drawnIn(picture)
    expect(share).toBeGreaterThan(0.15)
    expect(left).toBeGreaterThan(0)
    expect(top).toBeGreaterThan(0)
    expect(right).toBeLessThan(0.995)
    expect(bottom).toBeLessThan(0.995)
  })

  it('lets what it lies on show through around the building', () => {
    const { width, height } = picture
    for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]] as const) expect(alphaAt(picture, x, y)).toBe(0)
  })

  it('has light sides, dark sides and lines', () => {
    const tones = new Set<number>()
    for (let pixel = 0; pixel < picture.width * picture.height; pixel += 1) if (picture.rgba[pixel * 4 + 3]! > 250) tones.add(Math.floor(picture.rgba[pixel * 4]! / 32))
    expect(tones.size).toBeGreaterThanOrEqual(4)
  })
})

describe('what of a model is drawn', () => {
  const house = [blockAt(0, 0, 10), blockAt(10, 0, 10)]

  it('is nothing for a model without shapes', () => {
    expect(drawModel([], SIZE)).toBeNull()
  })

  it('is the building, at the size it has without what stands far from it', () => {
    const alone = drawnIn(drawModel([modelOf(house)], SIZE)!)
    const marked = drawnIn(drawModel([modelOf([...house, blockAt(400, 400, 1, 'IfcBuildingElementProxy')])], SIZE)!)
    expect(marked.share).toBeCloseTo(alone.share, 1)
  })

  it('is its rooms only where nothing is built', () => {
    const room = blockAt(2, 2, 30, 'IfcSpace')
    expect(sceneOf([modelOf([...house, room])])!.box).toEqual([0, 0, 0, 20, 10, 10])
    expect(sceneOf([modelOf([room])])!.box).toEqual(room.box)
  })

  it('is framed on the building, not on the terrain it stands on', () => {
    const terrain: Block = { ifcType: 'IfcSite', box: [-100, -1, -100, 100, 0, 100] }
    const scene = sceneOf([modelOf([...house, terrain])])!
    expect(scene.hasTerrain).toBe(true)
    expect(scene.box).toEqual([0, 0, 0, 20, 10, 10])
  })

  it('leaves out a see-through volume that is no building part', () => {
    const envelope: Block = { ifcType: 'IfcBuildingElementProxy', glass: true, box: [-5, 0, -5, 25, 30, 25] }
    expect(sceneOf([modelOf([...house, envelope])])!.box).toEqual([0, 0, 0, 20, 10, 10])
  })
})

describe('what belongs beside a building', () => {
  const boxes = (blocks: readonly Block[]) => blocks.map((block) => block.box)

  it('is another building close by, and no lone small thing', () => {
    const pair = boxes([blockAt(0, 0, 20), blockAt(30, 0, 15)])
    const marker = blockAt(60, 60, 0.5).box
    expect(withoutStrays([...pair, marker])).toEqual(pair)
  })

  it('keeps a model of one element', () => {
    const one = boxes([blockAt(0, 0, 3)])
    expect(withoutStrays(one)).toEqual(one)
  })
})
