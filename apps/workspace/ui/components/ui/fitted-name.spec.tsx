import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@/test-utils'
import { FittedName } from './fitted-name'

afterEach(() => vi.restoreAllMocks())

describe('FittedName', () => {
  it('measures again when the web font arrives', () => {
    let glyph = 20
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: (value: string) => ({ width: value.length * glyph }),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 20))
    const fonts = new EventTarget()
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })

    const { container } = render(<FittedName text="Grundriss Erdgeschoss.pdf" />)
    const name = container.firstElementChild as HTMLElement
    expect(name).toHaveAttribute('data-fitted', 'cut')

    glyph = 4
    act(() => void fonts.dispatchEvent(new Event('loadingdone')))

    expect(name).toHaveAttribute('data-fitted', 'whole')
    delete (document as { fonts?: unknown }).fonts
  })

  it('starts with the name that is seen, so a row stands on its line and not on the measuring copy', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: (value: string) => ({ width: value.length }),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 20))

    const { container } = render(<FittedName text="Grundriss.pdf" />)

    const [first] = container.firstElementChild!.querySelectorAll('span:not(.sr-only)')
    expect(first).toHaveTextContent('Grundriss.pdf')
  })
})
