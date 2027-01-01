import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePartsGlide } from './use-parts-glide'

const animated = vi.fn()
let resized = (): void => {}
const own = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')

beforeEach(() => {
  animated.mockClear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(told: () => void) {
        resized = told
      }
      observe() {}
      disconnect() {}
    }
  )
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, [first]: Keyframe[]) {
      animated(this.dataset.cardPart ?? 'ghost', first)
      return { finished: new Promise(() => {}), playState: 'finished' }
    },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  if (own) Object.defineProperty(Element.prototype, 'animate', own)
  else Reflect.deleteProperty(Element.prototype, 'animate')
})

const at = (top: number) => (part: HTMLElement | null) => void (part && (part.getBoundingClientRect = () => new DOMRect(0, top, 300, 20)))

function Card({ state, top }: { state: string; top: number }) {
  const card = useRef<HTMLDivElement>(null)
  usePartsGlide(card, state)
  return (
    <div ref={card}>
      <div key={state} ref={at(top)} data-card-part="picture">
        <span data-card-look="drawing">{state}</span>
      </div>
      {state === 'applied' && <p data-card-part="report">report</p>}
    </div>
  )
}

it('lets a part glide from where it stood, its old look fading over it, and a new part appear', () => {
  const { rerender, container } = render(<Card state="previewed" top={40} />)
  resized()
  expect(animated).not.toHaveBeenCalled()
  rerender(<Card state="applied" top={100} />)
  expect(animated.mock.calls).toEqual([
    ['ghost', { opacity: 1 }],
    ['picture', { translate: '0 -60px' }],
    ['report', { opacity: 0 }],
  ])
  expect(container.querySelector('[data-card-part=picture] [inert]')).toHaveTextContent('previewed')
})
