import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { FooterDrawer } from './footer-drawer'

const motions = vi.hoisted(() => [] as { from: unknown; step: (share: number) => void }[])
vi.mock('motion/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('motion/react')>()
  return {
    ...actual,
    animate: ((...args: unknown[]) => {
      const options = args[2] as { onUpdate: (share: number) => void }
      motions.push({ from: args[0], step: options.onUpdate })
      return { stop: () => {}, then: () => new Promise(() => {}) }
    }) as unknown as typeof actual.animate,
  }
})

const drawer = (panel: 'details' | null) => (
  <FooterDrawer id="drawer" panel={panel}>
    {() => <p>time</p>}
  </FooterDrawer>
)

describe('FooterDrawer', () => {
  it('opens towards the height its content has now, so what loads meanwhile does not jump in at the end', () => {
    const { rerender } = render(drawer(null))
    const frame = screen.getByTestId('answer-footer-drawer')
    let height = 100
    Object.defineProperty(frame.firstElementChild, 'offsetHeight', { configurable: true, get: () => height })

    rerender(drawer('details'))
    motions.at(-1)!.step(0.5)
    expect(frame.style.height).toBe('50px')

    height = 160
    motions.at(-1)!.step(1)
    expect(frame.style.height).toBe('160px')
  })

  it('reopened half way through closing, stands whole, and no motion holds an element to write to later', () => {
    motions.length = 0
    const { rerender } = render(drawer(null))
    const frame = screen.getByTestId('answer-footer-drawer')
    const body = frame.firstElementChild as HTMLElement

    rerender(drawer('details'))
    rerender(drawer(null))
    motions.at(-1)!.step(0.5)
    expect(body.style.opacity).not.toBe('')
    rerender(drawer('details'))

    expect([frame.style.height, frame.style.overflow, body.style.opacity]).toEqual(['', '', ''])
    expect(motions.map((motion) => typeof motion.from)).toEqual(['number', 'number'])
  })
})
