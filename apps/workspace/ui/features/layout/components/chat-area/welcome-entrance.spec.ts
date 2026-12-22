// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { motionInstant } from '@/components/motion'
import { welcomeEntrance } from './chat-area-helpers'

describe('welcomeEntrance', () => {
  test('reduced motion lands it in one frame either way', () => {
    for (const readerActed of [true, false]) {
      const { initial, transition } = welcomeEntrance({ readerActed, reducedMotion: true })
      expect(initial).toEqual({ opacity: 0 })
      expect(transition).toBe(motionInstant)
    }
  })
})
