import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useHeldInPlace } from './use-held-in-place'

it('keeps what was pressed where it stood until the picture has its height, and then lets go', () => {
  const scroller = document.createElement('div')
  scroller.style.overflowY = 'auto'
  const row = scroller.appendChild(document.createElement('div'))
  document.body.append(scroller)
  let above = 400
  row.getBoundingClientRect = () => ({ top: above - scroller.scrollTop }) as DOMRect
  scroller.scrollTop = 100
  const { result, rerender } = renderHook(({ risen }) => useHeldInPlace({ current: row }, risen), { initialProps: { risen: 0 } })
  act(() => result.current.hold(1))
  for (const [risen, height] of [[0.5, 450], [1, 520]]) {
    above = height
    rerender({ risen })
    expect(row.getBoundingClientRect().top).toBe(300)
  }
  above = 600
  rerender({ risen: 0.9 })
  expect(scroller.scrollTop).toBe(220)
  scroller.remove()
})
