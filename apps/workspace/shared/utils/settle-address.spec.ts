import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onRouterTransitionStart } from '../../instrumentation-client'
import { settleAddress } from './settle-address'

const at = (path: string): void => window.history.replaceState(null, '', path)

describe('tidying the address of a page a person may already be leaving', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    at('/app/projects/p1/chat?new=1')
    onRouterTransitionStart('/app/projects/p1/chat?new=1', 'replace')
  })
  afterEach(() => vi.useRealTimers())

  it('happens at once while nobody is leaving', () => {
    const replace = vi.fn()
    settleAddress(replace)
    expect(replace).toHaveBeenCalledTimes(1)
  })

  it('never happens once the tap made before it has landed', () => {
    const replace = vi.fn()
    onRouterTransitionStart('/app/projects/p1/files/open-points?assignee=me', 'push')
    settleAddress(replace)
    vi.advanceTimersByTime(5_000)
    expect(replace).not.toHaveBeenCalled()
    at('/app/projects/p1/files/open-points?assignee=me')
    vi.advanceTimersByTime(120_000)
    expect(replace).not.toHaveBeenCalled()
  })

  it('happens after all when the person is still here because the jump never landed', () => {
    const replace = vi.fn()
    onRouterTransitionStart('/app/projects/p1/files', 'push')
    settleAddress(replace)
    vi.advanceTimersByTime(61_000)
    expect(replace).toHaveBeenCalledTimes(1)
  })

  it('does not take a link to the page itself for leaving', () => {
    const replace = vi.fn()
    onRouterTransitionStart('/app/projects/p1/chat?new=1', 'push')
    settleAddress(replace)
    expect(replace).toHaveBeenCalledTimes(1)
  })
})
