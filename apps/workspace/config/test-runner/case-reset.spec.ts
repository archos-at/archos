import { beforeAll, describe, expect, it, vi } from 'vitest'

describe('what one case leaves behind', () => {
  const answer = vi.fn((_question?: string): unknown => 'default')
  const Built = vi.fn(function (this: { size: number }) {
    this.size = 1
  })

  beforeAll(() => {
    vi.stubEnv('CASE_RESET_FILE', 'whole file')
  })

  it('changes a mock, a variable and the clock, and ends without cleaning up', async () => {
    answer.mockReturnValueOnce('used').mockResolvedValueOnce('queued').mockRejectedValueOnce(new Error('queued'))
    answer.mockImplementationOnce(() => {
      throw new Error('queued')
    })
    expect(answer('a')).toBe('used')
    expect(answer.mock.calls).toEqual([['a']])
    vi.stubEnv('CASE_RESET_CASE', 'one case')
    vi.stubEnv('CASE_RESET_FILE', 'changed')
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2001-01-01T00:00:00Z'))
    expect(new Date().getFullYear()).toBe(2001)
  })

  it('reaches no later case', () => {
    expect(answer('b')).toBe('default')
    expect(answer.mock.calls).toEqual([['b']])
    expect(process.env.CASE_RESET_CASE).toBeUndefined()
    expect(process.env.CASE_RESET_FILE).toBe('whole file')
    expect(vi.isFakeTimers()).toBe(false)
    expect(new Date().getFullYear()).toBeGreaterThan(2001)
  })

  it('keeps an answer a case set for good, and one queued for a constructor', () => {
    Built.mockImplementationOnce(function (this: { size: number }) {
      this.size = 2
    })
    expect(new (Built as unknown as new () => { size: number })().size).toBe(2)
    expect(new (Built as unknown as new () => { size: number })().size).toBe(1)
    answer.mockReturnValue('kept')
  })

  it('still has it', () => {
    expect(answer()).toBe('kept')
  })
})
