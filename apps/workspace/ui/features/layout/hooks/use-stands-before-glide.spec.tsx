import { render } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { useStandsBeforeGlide } from './use-stands-before-glide'

function Card({ glideKey, animations }: { glideKey: string; animations: (card: HTMLElement) => unknown[] }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useStandsBeforeGlide(ref, glideKey)
  return (
    <div
      ref={(card) => {
        ref.current = card
        if (card) card.getAnimations = () => animations(card) as Animation[]
      }}
    />
  )
}

const running = (target: Element | null, endTime = 320, extra: object = {}) => ({
  ...extra,
  effect: { target, getComputedTiming: () => ({ endTime }) },
  finish: vi.fn(),
})

describe('useStandsBeforeGlide', () => {
  test('finishes what is opening inside the card, and nothing else', () => {
    const arriving = running(document.createElement('div'))
    const endless = running(document.createElement('div'), Infinity)
    const styled = running(document.createElement('div'), 320, { transitionProperty: 'opacity' })
    const own = running(null)
    let list: unknown[] = []
    const animations = (card: HTMLElement) => {
      own.effect.target = card
      return list
    }
    const { rerender } = render(<Card glideKey="resting" animations={animations} />)

    list = [arriving, endless, styled, own]
    rerender(<Card glideKey="open" animations={animations} />)

    expect(arriving.finish).toHaveBeenCalledTimes(1)
    expect(endless.finish).not.toHaveBeenCalled()
    expect(styled.finish).not.toHaveBeenCalled()
    expect(own.finish).not.toHaveBeenCalled()
  })
})
