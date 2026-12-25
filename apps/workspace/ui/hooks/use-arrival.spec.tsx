import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useArrival, useOpenedByArrival } from './use-arrival'

const Place = ({ id }: { id: string }) => <div ref={useArrival(id)} id={id} />

const scrolled = vi.fn()
let placeTop = 0
Element.prototype.scrollIntoView = function (this: Element) {
  scrolled(this.id)
  placeTop = 0
}
afterEach(() => {
  scrolled.mockClear()
  window.location.hash = ''
  placeTop = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useArrival', () => {
  it('brings the place a link points to into view once it is drawn, and no other', () => {
    window.location.hash = '#computers'
    const { rerender } = render(<p>…</p>)
    rerender(
      <>
        <Place id="copies" />
        <Place id="computers" />
      </>
    )
    expect(scrolled.mock.calls).toEqual([['computers']])
  })

  it('leaves the page where it is without such a link', () => {
    render(<Place id="computers" />)
    expect(scrolled).not.toHaveBeenCalled()
  })

  describe('while what stands above the place is still loading', () => {
    let frames: FrameRequestCallback[] = []
    let now = 0
    const nextFrame = (): void => {
      const due = frames
      frames = []
      for (const frame of due) frame(now)
    }
    const pushedDown = (): void => {
      placeTop = 300
      nextFrame()
    }
    const arrived = (): void => {
      vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
      vi.stubGlobal('cancelAnimationFrame', () => void (frames = []))
      vi.spyOn(performance, 'now').mockImplementation(() => now)
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => DOMRect.fromRect({ y: placeTop }))
      frames = []
      now = 0
      window.location.hash = '#computers'
      render(<Place id="computers" />)
    }

    it('keeps bringing the place back into view', () => {
      arrived()
      pushedDown()
      pushedDown()
      expect(scrolled.mock.calls).toEqual([['computers'], ['computers'], ['computers']])
    })

    it('lets go once the person scrolls', () => {
      arrived()
      window.dispatchEvent(new Event('wheel'))
      pushedDown()
      expect(scrolled.mock.calls).toEqual([['computers']])
    })

    it('lets go once the page has settled', () => {
      arrived()
      now = 2000
      pushedDown()
      expect(scrolled.mock.calls).toEqual([['computers']])
    })
  })
})

describe('useOpenedByArrival', () => {
  const Fold = ({ id }: { id: string }) => {
    const [open] = useOpenedByArrival(id)
    return <section id={id}>{open ? 'open' : 'folded'}</section>
  }

  const unfolded = (name: string): void => {
    const ended = new Event('animationend') as Event & { animationName: string }
    Object.defineProperty(ended, 'animationName', { value: name })
    act(() => void document.dispatchEvent(ended))
  }

  it('opens the fold a link leads to, and brings it into view again once it has unfolded', () => {
    window.location.hash = '#copies'
    const { getByText } = render(<Fold id="copies" />)
    expect(getByText('open')).toBeInTheDocument()
    expect(scrolled.mock.calls).toEqual([['copies']])
    unfolded('fade-in')
    expect(scrolled.mock.calls).toEqual([['copies']])
    unfolded('collapsible-open')
    unfolded('collapsible-open')
    expect(scrolled.mock.calls).toEqual([['copies'], ['copies']])
  })

  it('stays folded and moves nothing without such a link', () => {
    const { getByText } = render(<Fold id="copies" />)
    unfolded('collapsible-open')
    expect(getByText('folded')).toBeInTheDocument()
    expect(scrolled).not.toHaveBeenCalled()
  })
})
