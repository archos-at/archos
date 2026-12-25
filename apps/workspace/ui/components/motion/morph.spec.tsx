import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { MORPH_FLOW, useMorph } from './morph'

const rects = new Map<string, Partial<DOMRect>>()
const played: Array<{ id: string; keyframes: Keyframe[] }> = []
let reduced = false

const Thread = ({ open }: { open: boolean }) => {
  const box = useRef<HTMLDivElement>(null)
  useMorph(box, open, '[data-id="line"]')
  return (
    <div {...{ [MORPH_FLOW]: '' }}>
      <div data-id="row">
        <div ref={box} data-id="box">
          <button type="button" data-id="line" />
          {open && <div data-id="panel" />}
        </div>
      </div>
      <div data-id="answer" />
    </div>
  )
}

beforeEach(() => {
  played.length = 0
  reduced = false
  rects.set('line', { top: 100, bottom: 140, left: 0, right: 600, height: 40 })
  rects.set('box', { top: 100, bottom: 140, left: 0, right: 600, height: 40 })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return (rects.get(this.dataset.id ?? '') ?? {}) as DOMRect
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return rects.get(this.dataset.id ?? '')?.height ?? 0
  })
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null) {
    played.push({ id: (this as HTMLElement).dataset.id ?? '', keyframes: keyframes as Keyframe[] })
    return { cancel: () => {} } as Animation
  }
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: reduced && query.includes('reduce'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList
  )
})

afterEach(() => vi.restoreAllMocks())

const keyframesOf = (id: string) => played.filter((p) => p.id === id).map((p) => p.keyframes)

const openIt = () => {
  const view = render(<Thread open={false} />)
  rects.set('box', { top: 100, bottom: 460, left: 0, right: 600, height: 360 })
  view.rerender(<Thread open />)
}

describe('a box that opens grows out of its resting shape', () => {
  it('is uncovered from its line down to its whole self, and the thread below slides by what it grew', () => {
    openIt()

    expect(keyframesOf('box')).toHaveLength(1)
    expect(keyframesOf('box')[0][0]).toMatchObject({ clipPath: expect.stringMatching(/^inset\(0px 0px 320px 0px round/) })
    expect(keyframesOf('box')[0][1]).toMatchObject({ clipPath: expect.stringMatching(/^inset\(0px 0px 0px 0px round/) })
    expect(keyframesOf('answer')).toEqual([[{ translate: '0 -320px' }, { translate: '0 0' }]])
  })

  it('moves nothing when it closes', () => {
    const view = render(<Thread open />)
    view.rerender(<Thread open={false} />)
    expect(played).toEqual([])
  })

  it('moves nothing under reduced motion', () => {
    reduced = true
    openIt()
    expect(played).toEqual([])
  })
})
