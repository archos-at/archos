// @vitest-environment node
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  logStorageEviction,
  logStorageFailure,
} from './storage-logger'

describe('storage-logger', () => {
  let consoleDebugSpy: ReturnType<typeof vi.spyOn>
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    consoleDebugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {})
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleDebugSpy.mockRestore()
    consoleWarnSpy.mockRestore()
    consoleErrorSpy.mockRestore()
    vi.unstubAllEnvs()
  })

  describe('logStorageEviction', () => {
    test('ALWAYS logs an eviction (even in production)', () => {
      vi.stubEnv('NODE_ENV', 'production')

      logStorageEviction('s_old', 4096)

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Evicted'),
        expect.objectContaining({ conversationId: 's_old', chars: 4096 })
      )
    })
  })

  describe('logStorageFailure', () => {
    test('ALWAYS logs a write that could not be stored (even in production)', () => {
      vi.stubEnv('NODE_ENV', 'production')

      logStorageFailure('chat-store:messages:s_huge', 9_000_000, new Error('QuotaExceededError'))

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('nothing left to evict'),
        expect.objectContaining({ key: 'chat-store:messages:s_huge', error: 'QuotaExceededError' })
      )
    })
  })
})
