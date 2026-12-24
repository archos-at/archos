import { afterEach, beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@/test-utils'
import { PresentChips, PresentRows } from './presence-list'

interface Played {
  text: string
  to: Keyframe
  animation: { onfinish: (() => void) | null; playState: string; cancel: () => void }
}

let played: Played[] = []

beforeEach(() => {
  played = []
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    const animation = { onfinish: null, playState: 'running', cancel: () => undefined }
    played.push({ text: this.textContent ?? '', to: frames[1], animation })
    return animation as unknown as Animation
  } as typeof HTMLElement.prototype.animate
})

afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

const People = ({ names }: { names: string[] }) => (
  <ul>
    <PresentRows>
      {names.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </PresentRows>
  </ul>
)

test('the rows a list comes with stand there at once', () => {
  render(<People names={['Anna', 'Ben']} />)
  expect(played).toEqual([])
})

test('a row that is added opens in its own height', () => {
  const { rerender } = render(<People names={['Anna']} />)
  rerender(<People names={['Anna', 'Ben']} />)
  expect(played.map(({ text }) => text)).toEqual(['Ben'])
  expect(played[0].to).toMatchObject({ opacity: 1, overflow: 'hidden' })
})

test('a row that is taken away closes, answers nothing meanwhile, and is gone when it has', () => {
  const { rerender } = render(<People names={['Anna', 'Ben']} />)
  rerender(<People names={['Ben']} />)
  expect(played[0]).toMatchObject({ text: 'Anna', to: { height: '0px', minHeight: '0px', opacity: 0 } })
  expect(screen.getByText('Anna').inert).toBe(true)
  expect(screen.getByText('Ben').inert).toBe(false)
  act(() => played[0].animation.onfinish?.())
  expect(screen.queryByText('Anna')).toBeNull()
})

test('a chip closes in its width, with the gap to the next one', () => {
  const Chips = ({ names }: { names: string[] }) => (
    <div style={{ display: 'flex', columnGap: '6px' }}>
      <PresentChips>
        {names.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </PresentChips>
    </div>
  )
  const { rerender } = render(<Chips names={['Plan', 'Section']} />)
  rerender(<Chips names={['Section']} />)
  expect(played[0]).toMatchObject({ text: 'Plan', to: { width: '0px', marginRight: '-6px', opacity: 0 } })
})

test('a component that keeps its ref to itself still leaves', () => {
  const Row = ({ name }: { name: string }) => <li>{name}</li>
  const List = ({ names }: { names: string[] }) => (
    <ul>
      <PresentRows>
        {names.map((name) => (
          <Row key={name} name={name} />
        ))}
      </PresentRows>
    </ul>
  )
  const { rerender } = render(<List names={['Anna']} />)
  rerender(<List names={[]} />)
  expect(screen.queryByText('Anna')).toBeNull()
})
