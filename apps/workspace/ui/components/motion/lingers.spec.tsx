import { afterEach, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { Lingers } from './lingers'

const fades: { frames: Keyframe[]; onfinish?: () => void }[] = []
const original = HTMLElement.prototype.animate

afterEach(() => {
  HTMLElement.prototype.animate = original
  fades.length = 0
})

test('a card closed over a plan fades where it stood, answers nothing, and is gone', async () => {
  HTMLElement.prototype.animate = vi.fn((frames: Keyframe[]) => {
    const fade = { frames }
    fades.push(fade)
    return fade as unknown as Animation
  }) as never
  const plan = (card: boolean) => (
    <main>{card && <Lingers leaving={{ translate: '0 1rem' }}><button type="button">Reply</button></Lingers>}</main>
  )
  const { rerender } = render(plan(true))
  rerender(plan(false))
  await waitFor(() => expect(fades).toHaveLength(1))
  expect(fades[0].frames[1]).toEqual({ opacity: 0, translate: '0 1rem' })
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByText('Reply').closest('[inert]')).not.toBeNull()
  fades[0].onfinish?.()
  expect(screen.queryByText('Reply')).toBeNull()
})
