// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Drawing2D } from '@ifc-lite/drawing-2d'
import { PDFDocument } from 'pdf-lib'
import { onPaper, planPdf, planSheet, weightOf, winAnsi } from './plan-pdf'

const house = { min: { x: -9.2, y: -5.9 }, max: { x: 7.6, y: 2.7 } }

describe('planSheet', () => {
  it('puts a house on A4 at 1:100, a metre to the centimetre', () => {
    const sheet = planSheet(house)
    expect(sheet.paper.name).toBe('A4')
    expect(sheet.scale).toBe(100)
    const west = sheet.place({ x: -9.2, y: 0 })
    const east = sheet.place({ x: 7.6, y: 0 })
    expect(east.x - west.x).toBeCloseTo(168)
  })

  it('keeps north up: a point further south lies lower on the sheet', () => {
    const sheet = planSheet(house)
    expect(sheet.place({ x: 0, y: 2 }).y).toBeGreaterThan(sheet.place({ x: 0, y: -2 }).y)
  })

  it('takes a bigger sheet before a smaller scale, up to A0', () => {
    expect(planSheet({ min: { x: 0, y: 0 }, max: { x: 60, y: 30 } })).toMatchObject({ paper: { name: 'A1' }, scale: 100 })
    expect(planSheet({ min: { x: 0, y: 0 }, max: { x: 140, y: 80 } })).toMatchObject({ paper: { name: 'A1' }, scale: 200 })
  })
})

describe('planPdf', () => {
  it('writes one page the size of the sheet', async () => {
    const drawing = {
      config: { plane: { axis: 'y', position: 1, flipped: false } },
      bounds: house,
      lines: [{ line: { start: { x: -9.2, y: -5.9 }, end: { x: 7.6, y: -5.9 } }, category: 'cut', visibility: 'visible', entityId: 1, ifcType: 'IfcWall', modelIndex: 0 }],
      cutPolygons: [{ polygon: { outer: [{ x: -9.2, y: -5.9 }, { x: 7.6, y: -5.9 }, { x: 7.6, y: -5.6 }], holes: [] }, entityId: 1, ifcType: 'IfcWall', modelIndex: 0, isCut: true }],
      projectionPolygons: [],
    } as unknown as Drawing2D
    const pdf = await PDFDocument.load(await planPdf(drawing, 'Haus · Erdgeschoß · Grundriss'))
    const [page] = pdf.getPages()
    expect(pdf.getPageCount()).toBe(1)
    expect(page!.getWidth()).toBeCloseTo((297 * 72) / 25.4)
    expect(pdf.getTitle()).toBe('Haus · Erdgeschoß · Grundriss')
  })
})

describe('planPdf hatching', () => {
  const wall = (ifcType: string) =>
    ({
      config: { plane: { axis: 'y', position: 1, flipped: false } },
      bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 1 } },
      lines: [],
      cutPolygons: [{ polygon: { outer: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 1 }, { x: 0, y: 1 }], holes: [] }, entityId: 1, ifcType, modelIndex: 0, isCut: true }],
      projectionPolygons: [],
    }) as unknown as Drawing2D

  it('hatches a cut wall the way its type is drawn, and leaves a curtain wall plain', async () => {
    const hatched = (await planPdf(wall('IfcWall'), 'Haus')).length
    const plain = (await planPdf(wall('IfcCurtainWall'), 'Haus')).length
    expect(hatched).toBeGreaterThan(plain + 200)
  })
})

describe('weightOf', () => {
  it('draws a cut wall heaviest and furniture finest, whatever case the type is written in', () => {
    expect(weightOf('IFCWALL', true)).toBe(0.7)
    expect(weightOf('IfcFurniture', false)).toBe(0.13)
    expect(weightOf('IfcWall', true)).toBeGreaterThan(weightOf('IfcWall', false))
  })

  it('falls back to the plain cut and projection weights for a type without its own', () => {
    expect(weightOf('IfcRailing', true)).toBe(0.5)
    expect(weightOf(undefined, false)).toBe(0.18)
  })
})

describe('onPaper', () => {
  it('leaves a plan as it is: its y already runs south', () => {
    expect(onPaper('y')({ x: 2, y: 3 })).toEqual({ x: 2, y: 3 })
  })

  it('stands a section up and reads an x section the way the camera sees it', () => {
    expect(onPaper('z')({ x: 2, y: 3 })).toEqual({ x: 2, y: -3 })
    expect(onPaper('x')({ x: 2, y: 3 })).toEqual({ x: -2, y: -3 })
  })
})

describe('winAnsi', () => {
  it('keeps German and replaces what the standard font cannot write', () => {
    expect(winAnsi('Erdgeschoß · Küche')).toBe('Erdgeschoß · Küche')
    expect(winAnsi('一层')).toBe('??')
  })
})
