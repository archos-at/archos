// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseRevisionVisualChanges } from '@/lib/documents/revision-compare-types'
import { alignedTransform } from './compare-stage'

describe('the older page laid on the newer one', () => {
  it('leaves two pages that already lie on one another untouched', () => {
    expect(
      alignedTransform([1, 0, 0, 1, 0, 0], { width: 800, height: 600 }, { width: 800, height: 600 })
    ).toBeUndefined()
    expect(
      alignedTransform(null, { width: 800, height: 600 }, { width: 800, height: 600 })
    ).toBeUndefined()
  })

  it('moves a sheet with another Blattschnitt by its shift in pixels', () => {
    const style = alignedTransform(
      [1, 0, 0, 1, 0.1, -0.05],
      { width: 800, height: 600 },
      { width: 800, height: 600 }
    )
    expect(style?.transform).toBe(
      'matrix(1.000000,0.000000,0.000000,1.000000,80.000000,-30.000000)'
    )
    expect(style?.transformOrigin).toBe('0 0')
  })

  it('scales a consultant’s sheet at 1:50 onto a plan at 1:100', () => {
    const style = alignedTransform(
      [0.5, 0, 0, 0.5, 0, 0],
      { width: 800, height: 600 },
      { width: 800, height: 600 }
    )
    expect(style?.transform).toBe('matrix(0.500000,0.000000,0.000000,0.500000,0.000000,0.000000)')
  })
})

describe('what the comparison answers', () => {
  it('reads a comparison from the files with its placement', () => {
    const parsed = parseRevisionVisualChanges({
      regions: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: '„3,51“ jetzt „3,26“' }],
      summary: ['1 Stelle geändert, aus den Linien und Texten der Dateien gelesen.'],
      method: 'geometry',
      alignment: { matrix: [1, 0, 0, 1, 0.1, 0], anchors: 12 },
    })
    expect(parsed.method).toBe('geometry')
    expect(parsed.alignment).toEqual([1, 0, 0, 1, 0.1, 0])
  })

  it('keeps no placement for a picture comparison or a malformed one', () => {
    expect(
      parseRevisionVisualChanges({
        regions: [],
        summary: ['x'],
        alignment: { matrix: [1, 0, 0, 1, 0, 0] },
      }).alignment
    ).toBeUndefined()
    expect(
      parseRevisionVisualChanges({ method: 'geometry', alignment: { matrix: [1, 2] } }).alignment
    ).toBeNull()
  })
})
