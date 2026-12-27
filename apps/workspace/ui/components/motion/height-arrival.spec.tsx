import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@/test-utils'
import { AnimatePresence } from '.'
import { Arrival, HeightArrival, marginWithoutRoom } from './height-arrival'

interface Played {
  keyframes: Keyframe[]
  timing: KeyframeAnimationOptions
  animation: Animation
}

const played: Played[] = []
let reduced = false

const boxes: Record<string, { top: number; bottom: number }> = {}

beforeEach(() => {
  played.length = 0
  reduced = false
  for (const key of Object.keys(boxes)) delete boxes[key]
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = boxes[(this as HTMLElement).dataset.testid ?? ''] ?? { top: 0, bottom: 40 }
    return { ...box, height: box.bottom - box.top } as DOMRect
  })
  Element.prototype.animate = function (keyframes, timing) {
    const animation = { playState: 'running', cancel: vi.fn(), onfinish: null } as unknown as Animation
    played.push({ keyframes: keyframes as Keyframe[], timing: timing as KeyframeAnimationOptions, animation })
    return animation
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

afterEach(() => {
  vi.restoreAllMocks()
  delete (Element.prototype as { animate?: unknown }).animate
})

const Form = ({ error }: { error?: string }) => (
  <form>
    <input aria-label="name" />
    <Arrival>{error && <p role="alert">{error}</p>}</Arrival>
  </form>
)

const heights = ({ keyframes }: Played) => keyframes.map((frame) => frame.height)

describe('the place of something that comes and goes', () => {
  it('stands at once when it came with its surroundings', () => {
    render(<Form error="Too long" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Too long')
    expect(played).toEqual([])
  })

  it('opens from no height, and closes to none before it is gone', () => {
    const { rerender } = render(<Form />)
    rerender(<Form error="Too long" />)
    expect(heights(played[0])).toEqual(['0px', '40px'])

    played[0].animation = Object.assign(played[0].animation, { playState: 'finished' })
    rerender(<Form />)
    expect(heights(played[1])).toEqual(['40px', '0px'])
    expect(played[1].timing.fill).toBe('forwards')
    const leaving = screen.getByText('Too long')
    expect(leaving.closest('[inert]')).not.toBeNull()

    act(() => played[1].animation.onfinish?.call(played[1].animation, {} as AnimationPlaybackEvent))
    expect(screen.queryByText('Too long')).toBeNull()
  })

  it('turns round where it stands when it is wanted again on its way out', () => {
    const { rerender } = render(<Form error="Too long" />)
    rerender(<Form />)
    boxes[''] = { top: 0, bottom: 12 }
    rerender(<Form error="Too short" />)
    expect(played[0].animation.cancel).toHaveBeenCalled()
    expect(heights(played[1])[0]).toBe('12px')
    expect(screen.getByRole('alert')).toHaveTextContent('Too short')
    expect(screen.getByRole('alert').closest('[inert]')).toBeNull()
  })

  it('is there and gone at once under reduced motion', () => {
    reduced = true
    const { rerender } = render(<Form />)
    rerender(<Form error="Too long" />)
    rerender(<Form />)
    expect(screen.queryByText('Too long')).toBeNull()
    expect(played).toEqual([])
  })

  it('opens and closes a row of a list as it does a block', () => {
    const List = ({ ids }: { ids: string[] }) => (
      <ul>
        <AnimatePresence initial={false}>
          {ids.map((id) => (
            <HeightArrival key={id} as="li" testId={id}>
              {id}
            </HeightArrival>
          ))}
        </AnimatePresence>
      </ul>
    )
    const { rerender } = render(<List ids={['a', 'b']} />)
    rerender(<List ids={['a', 'b', 'c']} />)
    rerender(<List ids={['a', 'c']} />)
    expect(played).toHaveLength(2)
    expect(screen.getByTestId('b')).toHaveAttribute('inert')
    expect(screen.getByTestId('b').tagName).toBe('LI')
  })
})

describe('the room a closed block still takes', () => {
  const measure = (markup: string) => {
    document.body.innerHTML = `<div>${markup}</div>`
    const frame = document.querySelector<HTMLElement>('[data-testid="frame"]')
    if (!frame) throw new Error('no frame')
    return marginWithoutRoom(frame)
  }

  it('is the gap to what stands before it', () => {
    boxes.before = { top: 0, bottom: 20 }
    boxes.frame = { top: 36, bottom: 76 }
    expect(measure('<p data-testid="before"></p><p data-testid="frame"></p>')).toBe(-16)
  })

  it('leaves out the margin it keeps to what follows', () => {
    boxes.before = { top: 0, bottom: 20 }
    boxes.frame = { top: 36, bottom: 76 }
    expect(measure('<p data-testid="before"></p><p data-testid="frame" style="margin-bottom: 16px"></p><p></p>')).toBe(0)
  })

  it('is the gap to what follows when nothing stands before it', () => {
    boxes.frame = { top: 0, bottom: 40 }
    boxes.after = { top: 52, bottom: 90 }
    expect(measure('<p data-testid="frame"></p><p data-testid="after"></p>')).toBe(-12)
  })

  it('looks past a neighbour that is out of the flow', () => {
    boxes.before = { top: 0, bottom: 20 }
    boxes.hidden = { top: 0, bottom: 1 }
    boxes.frame = { top: 28, bottom: 76 }
    expect(
      measure('<p data-testid="before"></p><p data-testid="hidden" style="position: absolute"></p><p data-testid="frame"></p>')
    ).toBe(-8)
  })
})
