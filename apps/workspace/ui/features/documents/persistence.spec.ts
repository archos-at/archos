import { describe, test, expect, beforeEach } from 'vitest'
import { sessionHasKnownCollection, markSessionHasCollection, unmarkSessionCollection } from './persistence'

describe('persistence', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe('session collection tracking', () => {
    const COLLECTIONS_KEY = 'documents_sessions_with_collections'

    describe('sessionHasKnownCollection', () => {
      test('returns true when session is tracked', () => {
        localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(['session-1']))

        expect(sessionHasKnownCollection('session-1')).toBe(true)
      })

      test('returns false for untracked session', () => {
        localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(['session-1']))

        expect(sessionHasKnownCollection('session-2')).toBe(false)
      })

      test('returns false on invalid JSON', () => {
        localStorage.setItem(COLLECTIONS_KEY, 'not json')

        expect(sessionHasKnownCollection('session-1')).toBe(false)
      })
    })

    describe('markSessionHasCollection', () => {
      test('adds session to tracked list', () => {
        markSessionHasCollection('session-1')

        const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]')
        expect(stored).toEqual(['session-1'])
      })

      test('does not duplicate an already-tracked session', () => {
        markSessionHasCollection('session-1')
        markSessionHasCollection('session-1')

        const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]')
        expect(stored).toEqual(['session-1'])
      })

      test('tracks multiple sessions', () => {
        markSessionHasCollection('session-1')
        markSessionHasCollection('session-2')

        const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]')
        expect(stored).toEqual(['session-1', 'session-2'])
      })

      test('caps at 200 sessions with FIFO eviction', () => {
        const sessions = Array.from({ length: 200 }, (_, i) => `session-${i}`)
        localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(sessions))

        markSessionHasCollection('session-new')

        const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]')
        expect(stored).toHaveLength(200)
        expect(stored).not.toContain('session-0')
        expect(stored).toContain('session-new')
        expect(stored).toContain('session-1')
      })
    })

    describe('unmarkSessionCollection', () => {
      test('removes session from tracked list', () => {
        localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(['session-1', 'session-2']))

        unmarkSessionCollection('session-1')

        const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]')
        expect(stored).toEqual(['session-2'])
      })

      test('does nothing if session not tracked', () => {
        localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(['session-1']))

        unmarkSessionCollection('session-999')

        const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]')
        expect(stored).toEqual(['session-1'])
      })
    })
  })
})
