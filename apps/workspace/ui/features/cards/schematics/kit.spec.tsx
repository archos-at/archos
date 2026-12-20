import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MAX_LABEL_GROWTH, SchematicCanvas, SvgLabel, legibleLabelSize } from './kit'

describe('legibleLabelSize', () => {
  it('caps the growth at 2×, even when the minimum is not reached', () => {
    expect(MAX_LABEL_GROWTH).toBe(2)

    expect(legibleLabelSize(8, 0.4)).toBeCloseTo(8 * MAX_LABEL_GROWTH)
  })
})

describe('SchematicCanvas label declutter', () => {
  afterEach(() => vi.restoreAllMocks())

  const rectOf = (left: number, top: number, width: number, height = 12): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect

  it('nudges a label that overprints another, and one cut by the edge', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this instanceof SVGSVGElement) return rectOf(0, 0, 350, 200)
      const label = this.textContent
      if (label === 'GK4-Grenze') return rectOf(150, 40, 70)
      if (label === '+11 m') return rectOf(150, 44, 40)
      if (label === 'Ungünstigster Punkt') return rectOf(-12, 120, 90)
      return rectOf(0, 0, 0, 0)
    })
    const { container } = render(
      <SchematicCanvas viewW={500} viewH={200} label="Schnitt">
        <SvgLabel x={0} y={0}>GK4-Grenze</SvgLabel>
        <SvgLabel x={0} y={5}>+11 m</SvgLabel>
        <SvgLabel x={0} y={50}>Ungünstigster Punkt</SvgLabel>
      </SchematicCanvas>
    )
    const [grenze, hoehe, start] = Array.from(container.querySelectorAll('text'))

    expect(grenze.hasAttribute('dy')).toBe(false)
    expect(Number(hoehe.getAttribute('dy'))).toBeGreaterThan(0)
    expect(Number(start.getAttribute('dx'))).toBeCloseTo((12 + 2) / 0.7)
  })
})
