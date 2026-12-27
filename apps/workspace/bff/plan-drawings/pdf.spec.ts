// @disk-inputs: public/excalidraw/fonts/Excalifont/**, public/excalidraw/fonts/Liberation/**
/**
 * @vitest-environment node
 */
import { degrees, PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { inkOf, TooMuchInk } from './ink'
import { colourOf, isClear } from './ink/colours'
import { around, boxOfOps, placedAt, type Box, type Ink } from './ink/marks'
import { faceOf, withDrawings, type PrintedDrawing } from './pdf'
import type { StoredElement } from './wire'

const PAGE = { x: 0, y: 0, width: 1000, height: 700 }

const extent = (ink: readonly Ink[]): Box => around(ink.flatMap(({ marks, matrix }) => marks.map((mark) => boxOfOps(mark.ops, matrix)))) as Box
const skeleton = (...elements: StoredElement[]) => inkOf({ form: 'skeleton', elements }, 0.5)
const drawing = (more: Partial<PrintedDrawing> = {}): PrintedDrawing => ({
  page: 1,
  form: 'skeleton',
  elements: [{ type: 'rectangle', x: 100, y: 100, width: 200, height: 100, strokeColor: '#e03131' }],
  tag: null,
  isOlder: false,
  ...more,
})

async function plan(turn = 0): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  for (let index = 0; index < 2; index++) document.addPage([1000, 700]).setRotation(degrees(turn))
  return document.save()
}

const drawnPages = async (pdf: Uint8Array): Promise<boolean[]> =>
  (await PDFDocument.load(pdf)).getPages().map((page) => page.node.normalizedEntries().XObject.keys().some((key) => key.toString().startsWith('/Drawings')))

describe('where a drawing stands on the page', () => {
  it.each([
    [0, [0, 700], [1000, 700]],
    [90, [0, 0], [0, 700]],
    [180, [1000, 0], [0, 0]],
    [270, [1000, 700], [1000, 0]],
  ])('puts the shown top corners of a page turned by %i in their stored places', (turn, left, right) => {
    const { matrix } = faceOf(PAGE, turn)
    const near = (point: readonly number[]) => point.map((value) => Math.round(value))
    expect(near(placedAt(0, 0, matrix))).toEqual(left)
    expect(near(placedAt(1000, 0, matrix))).toEqual(right)
  })

  it('counts from the corner of the crop box', () => {
    expect(placedAt(0, 0, faceOf({ x: 50, y: 20, width: 500, height: 400 }, 0).matrix)).toEqual([50, 420])
  })
})

describe('the strokes of a drawing', () => {
  it('reads shares of the page height in a skeleton', () => {
    const { y, height } = extent(skeleton({ type: 'rectangle', x: 100, y: 200, width: 300, height: 400 }))
    expect(Math.abs(y - 100)).toBeLessThan(4)
    expect(Math.abs(height - 200)).toBeLessThan(6)
  })

  it('draws the same hand every time', () => {
    const shape = { type: 'ellipse', x: 1, y: 1, width: 300, height: 400 }
    expect(skeleton(shape)).toEqual(skeleton(shape))
  })

  it('leaves the line of an arrow blank behind its words', () => {
    const [arrow, words] = skeleton({ type: 'arrow', x: 0, y: 100, width: 400, height: 0, label: { text: '1,20 m', fontFamily: 2, fontSize: 16 } })
    expect(arrow.gap).toBeDefined()
    expect(extent([words]).x).toBeGreaterThan(150)
  })

  it('grows a shape that is too small for its words, and frames what it holds', () => {
    const [box] = skeleton({ type: 'rectangle', x: 0, y: 0, width: 80, height: 10, label: { text: 'eins zwei drei vier fünf', fontFamily: 2, fontSize: 16 } })
    expect(extent([box]).height).toBeGreaterThan(40)
    const [frame, held] = skeleton({ type: 'frame', children: ['a'] }, { id: 'a', type: 'rectangle', x: 100, y: 200, width: 100, height: 100 })
    expect(extent([{ ...frame, marks: frame.marks.slice(1) }])).toMatchObject({ x: 90, y: 90, width: 120, height: 70 })
    expect(held.clip).toBeDefined()
  })

  it('draws every shape a person can draw, and none that was deleted', () => {
    const at = { x: 0, y: 0, width: 100, height: 100, seed: 1 }
    const points = [[0, 0], [100, 40], [60, 90], [0, 0]]
    const types = ['rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'freedraw', 'text', 'frame']
    const elements = types.map((type) => ({ ...at, type, id: type, points, pressures: [], simulatePressure: true, text: 'Wände', roundness: { type: 2 } }))
    expect(inkOf({ form: 'scene', elements }, 1)).toHaveLength(types.length)
    expect(inkOf({ form: 'scene', elements: elements.map((element) => ({ ...element, isDeleted: true })) }, 1)).toEqual([])
  })

  it('stops at a drawing no page could hold', () => {
    const elements = Array.from({ length: 5000 }, (_, index) => ({
      type: 'rectangle', id: String(index), x: 0, y: 0, width: 4900, height: 4900, strokeWidth: 0.25, backgroundColor: '#ff0000', fillStyle: 'hachure', seed: 1,
    }))
    expect(() => inkOf({ form: 'scene', elements }, 1)).toThrow(TooMuchInk)
  })

  it('reads the colours of Excalidraw, and its ink for anything else', () => {
    expect(colourOf('#f00')).toEqual({ red: 1, green: 0, blue: 0, alpha: 1 })
    expect(colourOf('q Q rg')).toEqual(colourOf('#1e1e1e'))
    expect([isClear('transparent'), isClear('#ffffff00'), isClear('#fff')]).toEqual([true, true, false])
  })
})

describe('the plan with its drawings', () => {
  it('writes on the page that was drawn on and leaves the others alone', async () => {
    expect(await drawnPages(await withDrawings(await plan(), [drawing({ page: 2, tag: 'Index B', isOlder: true }), drawing({ page: 9 })]))).toEqual([false, true])
  })

  it('writes on a turned page', async () => {
    expect(await drawnPages(await withDrawings(await plan(90), [drawing()]))).toEqual([true, false])
  })
})
