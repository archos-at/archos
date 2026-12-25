import { afterEach, describe, expect, it } from 'vitest'
import { hiddenShares, placeBetween, sendSheet, sheetWithin, useSheetFlight } from './sheet-flight'

const STAGE = { left: 800, top: 50, width: 600, height: 800 }

describe('where a sheet flies', () => {
  it('stands whole and centred in the stage, whatever its proportion', () => {
    for (const aspect of [1.414, 0.707, 4]) {
      const place = sheetWithin(STAGE, aspect)
      expect(place.width / place.height).toBeCloseTo(aspect)
      expect(hiddenShares(place, STAGE)).toEqual([0, 0, 0, 0])
      expect(place.left + place.width / 2).toBeCloseTo(STAGE.left + STAGE.width / 2)
    }
  })

  it('starts and ends exactly on its two places', () => {
    const from = { left: 10, top: 20, width: 100, height: 70 }
    expect(placeBetween(from, STAGE, 0)).toEqual(from)
    expect(placeBetween(from, STAGE, 1)).toEqual(STAGE)
  })

  it('knows what of a zoomed sheet lies outside the view', () => {
    expect(hiddenShares({ left: 0, top: 0, width: 200, height: 100 }, { left: 50, top: 0, width: 100, height: 50 })).toEqual([0, 0.25, 0.5, 0.25])
  })
})

describe('sendSheet', () => {
  afterEach(() => document.body.replaceChildren())

  it('leaves the view to open on its own when the picture is not drawn yet', () => {
    const sheet = document.createElement('div')
    document.body.append(sheet)
    sendSheet(sheet, { documentId: 'doc-1', page: 1 })
    sendSheet(null, { documentId: 'doc-1', page: 1 })
    expect(useSheetFlight.getState().documentId).toBeNull()
    expect(document.querySelector('[data-sheet-flight]')).toBeNull()
  })
})
