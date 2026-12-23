import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useArrival } from './use-arrival'

const Place = ({ id }: { id: string }) => <div ref={useArrival(id)} id={id} />

describe('useArrival', () => {
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled(this.id)
  }
  afterEach(() => {
    scrolled.mockClear()
    window.location.hash = ''
  })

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
