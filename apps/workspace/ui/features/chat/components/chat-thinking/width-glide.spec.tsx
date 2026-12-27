import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { motionInstant, motionMove } from '@/components/motion'
import { WidthGlide } from './width-glide'

const CHAR = 8
const played: Array<{ id: string; keyframes: Keyframe[]; composite?: CompositeOperation }> = []

const Line = ({ words, leaving }: { words: string; leaving?: boolean }) => (
  <button type="button">
    <WidthGlide glideKey={words} transition={motionMove} className="">
      <span data-id="label">{words}</span>
    </WidthGlide>
    {leaving && <span data-id="old-summary" style={{ position: 'absolute' }} />}
    <span data-id="summary" />
    <span style={{ display: 'contents' }}>
      <span data-id="chevron" />
    </span>
  </button>
)

beforeEach(() => {
  played.length = 0
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: (this.textContent ?? '').length * CHAR } as DOMRect
  })
  Element.prototype.animate = function (
    this: Element,
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions
  ) {
    played.push({ id: (this as HTMLElement).dataset.id ?? 'box', keyframes: keyframes as Keyframe[], composite: typeof options === 'object' ? options.composite : undefined })
    return { cancel: () => {}, playState: 'running' } as Animation
  }
})

afterEach(() => vi.restoreAllMocks())

const keyframesOf = (id: string) => played.filter((p) => p.id === id).map((p) => p.keyframes)

describe('a label that changes its words', () => {
  it('takes its new width at once and uncovers the new words with a clip, never animating a width', () => {
    const view = render(<Line words="Sucht" />)
    view.rerender(<Line words="Sucht nach Brandschutz" />)

    expect(keyframesOf('box')).toEqual([[{ clipPath: 'inset(0px 136px 0px 0px)' }, { clipPath: 'inset(0px 0px 0px 0px)' }]])
    expect(played.flatMap((p) => p.keyframes).some((k) => 'width' in k || 'minWidth' in k)).toBe(false)
  })

  it('slides what follows from where it stood, through a wrapper with no box of its own, adding to any other glide it rides, and leaves a part already leaving where it is', () => {
    const view = render(<Line words="Sucht nach Brandschutz" />)
    view.rerender(<Line words="Sucht" leaving />)

    for (const id of ['summary', 'chevron']) {
      expect(keyframesOf(id)).toEqual([[{ translate: '136px 0px' }, { translate: '0px 0px' }]])
    }
    expect(played.filter((p) => p.id === 'chevron').map((p) => p.composite)).toEqual(['add'])
    expect(keyframesOf('old-summary')).toEqual([])
    expect(keyframesOf('label')).toEqual([])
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
