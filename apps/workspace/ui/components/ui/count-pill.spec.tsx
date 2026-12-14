import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { CountPill } from './count-pill'

describe('CountPill with a count', () => {
  const pill = (count: number, max?: number): HTMLElement => {
    const { container } = render(<CountPill count={count} max={max} />)
    return container.querySelector('[data-slot="count-pill"]') as HTMLElement
  }
  const visible = (element: HTMLElement): string =>
    Array.from(element.childNodes)
      .filter((node) => !(node instanceof HTMLElement && node.classList.contains('sr-only')))
      .map((node) => node.textContent)
      .join('')

  it('shows zero as zero — an absent number would read as "unknown"', () => {
    const element = pill(0)
    expect(visible(element)).toBe('0')
    expect(element).not.toHaveAttribute('title')
    expect(element).toHaveAttribute('data-count', '0')
  })

  it('shows 99 whole: the cap is inclusive', () => {
    const element = pill(99)
    expect(visible(element)).toBe('99')
    expect(element.querySelector('.sr-only')).toBeNull()
  })

  it('caps 100 at 99+, and the exact count stays readable to assistive tech and on hover', () => {
    const element = pill(100)
    expect(visible(element)).toBe('99+')
    expect(element.querySelector('[aria-hidden]')).toHaveTextContent('99+')
    expect(element.querySelector('.sr-only')).toHaveTextContent(/^100$/)
    expect(element).toHaveAttribute('title', '100')
  })

  it('takes a different cap where a surface needs one', () => {
    expect(visible(pill(10, 9))).toBe('9+')
    expect(visible(pill(12345, Number.POSITIVE_INFINITY))).toBe('12345')
  })
})
