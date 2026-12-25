import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useArrival, useOpenedByArrival } from './use-arrival'

const Place = ({ id }: { id: string }) => <div ref={useArrival(id)} id={id} />

const scrolled = vi.fn()
Element.prototype.scrollIntoView = function (this: Element) {
  scrolled(this.id)
}
afterEach(() => {
  scrolled.mockClear()
  window.location.hash = ''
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
