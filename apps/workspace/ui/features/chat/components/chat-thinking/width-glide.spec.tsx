import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { motionInstant, motionMove } from '@/components/motion'
import { WidthGlide } from './width-glide'

const CHAR = 8
const played: Array<{ id: string; keyframes: Keyframe[] }> = []

const Line = ({ words, leaving }: { words: string; leaving?: boolean }) => (
  <button type="button">
    <WidthGlide glideKey={words} transition={motionMove} className="">
      <span data-id="label">{words}</span>
    </WidthGlide>
    {leaving && <span data-id="old-summary" data-rides-glide style={{ position: 'absolute' }} />}
    <span data-id="summary" data-rides-glide />
  </button>
)

beforeEach(() => {
  played.length = 0
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: (this.textContent ?? '').length * CHAR } as DOMRect
  })
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null) {
    played.push({ id: (this as HTMLElement).dataset.id ?? 'box', keyframes: keyframes as Keyframe[] })
    return { cancel: () => {}, playState: 'running' } as Animation
  }
})

afterEach(() => vi.restoreAllMocks())

const keyframesOf = (id: string) => played.filter((p) => p.id === id).map((p) => p.keyframes)

describe('a label that changes its words', () => {
  it('opens its box from the old width to the new one and holds the new words at their full width', () => {
    const view = render(<Line words="Sucht" />)
    view.rerender(<Line words="Sucht nach Brandschutz" />)

    expect(keyframesOf('box')).toEqual([[{ width: '40px' }, { width: '176px' }]])
    expect(keyframesOf('label')).toEqual([[{ minWidth: '176px' }, { minWidth: '176px' }]])
  })

  it('carries a part leaving after it along to where the line now ends, and leaves the staying parts to the flow', () => {
    const view = render(<Line words="Sucht" />)
    view.rerender(<Line words="Sucht nach Brandschutz" leaving />)

    expect(keyframesOf('old-summary')).toEqual([[{ transform: 'translateX(0)' }, { transform: 'translateX(136px)' }]])
    expect(keyframesOf('summary')).toEqual([])
  })

  it('does not move at all under reduced motion, nor when the width is the same', () => {
    const view = render(<Line words="Sucht" />)
    view.rerender(<Line words="Liest" />)
    expect(played).toEqual([])

    const still = render(
      <button type="button">
        <WidthGlide glideKey="a" transition={motionInstant} className="">
          a
        </WidthGlide>
      </button>
    )
    still.rerender(
      <button type="button">
        <WidthGlide glideKey="a longer label" transition={motionInstant} className="">
          a longer label
        </WidthGlide>
      </button>
    )
    expect(played).toEqual([])
  })
})
