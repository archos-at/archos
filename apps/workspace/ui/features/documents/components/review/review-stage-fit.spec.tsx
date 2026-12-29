import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { ReviewStageContext, useCardFit, useCardReach } from './review-stage'

function Hung({ shift }: { shift: string }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useCardFit(ref, 'right')
  return (
    <div data-testid="anchor">
      <div ref={ref} data-testid="card" style={{ '--card-shift': shift } as React.CSSProperties} />
    </div>
  )
}

const rectAt = (top: number) => ({ top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => null }) as DOMRect

afterEach(() => vi.restoreAllMocks())

describe('a card beside its mark', () => {
  it('measures from where it hangs, so a shift still easing in never adds to the next one', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rectAt(371))
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(555)
    render(
      <ReviewStageContext.Provider value={() => ({ top: 64, bottom: 800 })}>
        <Hung shift="252px" />
      </ReviewStageContext.Provider>
    )

    expect(screen.getByTestId('card').style.getPropertyValue('--card-shift')).toBe('126px')
  })
})

describe('a card and the tool rail', () => {
  const rail = () => ({ top: 64, bottom: 800, left: 12, right: 940 })
  const lay = (anchorLeft: number) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...rectAt(100), left: anchorLeft })
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(16)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(448)
    render(
      <ReviewStageContext.Provider value={rail}>
        <Hung shift="0px" />
      </ReviewStageContext.Provider>
    )
    return screen.getByTestId('card').style.translate
  }

  it('moves left by what it would reach under the rail', () => {
    expect(lay(520)).toBe('-44px 0')
  })

  it('stays where it hangs when it is clear of the rail', () => {
    expect(lay(400)).toBe('')
  })

  it('tells the page how far from its left edge a card may reach', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...rectAt(0), left: 140 })
    function Page() {
      const ref = useRef<HTMLDivElement | null>(null)
      return <div ref={ref} data-testid="page" data-reach={useCardReach(ref, 800, 'mark')} />
    }
    render(
      <ReviewStageContext.Provider value={rail}>
        <Page />
      </ReviewStageContext.Provider>
    )
    expect(screen.getByTestId('page').dataset.reach).toBe('800')
  })
})
