import { expect, test } from 'vitest'
import { windowTop } from './window-top'

test('a window keeps the upper edge it opened with and rises only before it would leave the screen', () => {
  expect(windowTop(400, 800)).toEqual({ '--window-top': '25.000dvh', '--window-shift': 'min(0px, calc(100dvh - 1rem - 25.000dvh - 100%))' })
  expect(windowTop(900, 800)['--window-top']).toBe('0.000dvh')
})
