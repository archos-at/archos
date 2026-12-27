// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { REGION_MAX_ZOOM, regionZoom, unionBox } from './use-pdf-region-frame'

const page = { width: 1000, height: 700 }
const frame = { width: 800, height: 600 }

describe('framing a region in the viewer', () => {
  test('zooms until the region fills about a third of the frame, the tighter side deciding', () => {
    expect(regionZoom({ box: [0.4, 0.4, 0.5, 0.45], page, frame, zoom: 1, maxZoom: 20 })).toBeCloseTo(
      (0.3 * 800) / 100
    )
  })

  test('never zooms out, and stops at the viewer’s limit', () => {
    expect(regionZoom({ box: [0, 0, 1, 1], page, frame, zoom: 1, maxZoom: 20 })).toBe(1)
    expect(regionZoom({ box: [0.5, 0.5, 0.5001, 0.5001], page, frame, zoom: 1, maxZoom: 4 })).toBe(4)
  })

  test('frames a short span with its surroundings instead of zooming in on it alone', () => {
    const span = { box: [0.5, 0.5, 0.51, 0.5] as [number, number, number, number], page, frame }
    expect(regionZoom({ ...span, zoom: 1, maxZoom: 24 })).toBe(REGION_MAX_ZOOM)
    expect(regionZoom({ ...span, zoom: 6, maxZoom: 24 })).toBe(6)
    const alone = { box: [0.4, 0.4, 0.5, 0.45] as [number, number, number, number], frame, maxZoom: 24, alone: true }
    expect(regionZoom({ ...alone, page: { width: page.width * 6, height: page.height * 6 }, zoom: 6 })).toBeCloseTo(regionZoom({ ...alone, page, zoom: 1 }))
  })

  test('zooms out for a target that does not fit, where the caller asks to fit it', () => {
    const wide = { box: [0, 0, 1, 1] as [number, number, number, number], page: { width: 3000, height: 2100 }, frame, maxZoom: 20 }
    expect(regionZoom({ ...wide, zoom: 3 })).toBe(3)
    expect(regionZoom({ ...wide, zoom: 3, shrinkToFit: true })).toBeCloseTo((3 * 0.9 * 800) / 3000)
    expect(regionZoom({ box: [0.4, 0.4, 0.5, 0.45], page, frame, zoom: 1, maxZoom: 20, shrinkToFit: true })).toBeCloseTo(2.4)
  })

  test('grows a drawing’s extents to fill the frame as a fit would, where the caller asks to fill it', () => {
    const extents = { box: [0.1, 0.1, 0.7, 0.6] as [number, number, number, number], page: { width: 320, height: 224 }, frame: { width: 320, height: 640 } }
    expect(regionZoom({ ...extents, zoom: 1, maxZoom: 20 })).toBe(1)
    expect(regionZoom({ ...extents, zoom: 1, maxZoom: 20, fill: true, shrinkToFit: true })).toBeCloseTo((0.9 * 320) / (0.6 * 320))
  })

  test('frames every region on the page together', () => {
    expect(
      unionBox([{ box: [0.1, 0.2, 0.3, 0.4] }, { box: [0.25, 0.1, 0.5, 0.3] }])
    ).toEqual([0.1, 0.1, 0.5, 0.4])
  })
})
