import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { ReviewStageContext, useCardFit } from './review-stage'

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
