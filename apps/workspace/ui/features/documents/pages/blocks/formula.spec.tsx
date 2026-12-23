import { describe, expect, it } from 'vitest'
import { render } from '@/test-utils'
import { Formula } from './formula'

const drawn = (value: string): HTMLElement => render(<Formula value={value} />).container

const largestSize = (container: HTMLElement): number =>
  Math.max(0, ...[...container.querySelectorAll<HTMLElement>('[style]')].flatMap((element) => [...(element.getAttribute('style') ?? '').matchAll(/([\d.]+)em/g)].map(([, size]) => Number(size))))

describe('a formula in a page', () => {
  it.each(['a^2 + b^2', '\\text{costs \\$5}', 'x\n+ y', ''])('is drawn in one line: %j', (value) => {
    const container = drawn(value)
    expect(container.querySelectorAll('.katex')).toHaveLength(1)
    expect(container.querySelector('.katex-display')).toBeNull()
  })

  it('never grows past the size a formula may have, whoever wrote it', () => {
    const container = drawn('\\rule{9999em}{9999em}')
    expect(container.querySelector('.katex')).not.toBeNull()
    expect(largestSize(container)).toBeGreaterThan(0)
    expect(largestSize(container)).toBeLessThanOrEqual(20)
  })

  it('writes HTML and links of a formula as text', () => {
    const container = drawn('\\href{javascript:alert(1)}{x} \\text{<img src=x onerror=alert(1)>}')
    expect(container.querySelector('a, img')).toBeNull()
  })

  it('shows what it cannot read instead of failing', () => {
    expect(drawn('\\frac{a').textContent).toContain('\\frac{a')
  })
})
