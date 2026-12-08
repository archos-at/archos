/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { upstreamContext } from '@/lib/analytics/upstream-error'
import { UpstreamError } from '@/lib/api/errors'
import { measuringServiceUnreachable } from './unreachable'

describe('measuringServiceUnreachable', () => {
  it('tells a timeout apart and keeps the fetch error as its cause', () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    const error = measuringServiceUnreachable('drawingTapeMeasure', timeout)
    expect(error).toBeInstanceOf(UpstreamError)
    expect(error.message).toBe('The measuring service did not answer in time')
    expect(error.cause).toBe(timeout)
    expect(upstreamContext(error)).toEqual({
      operation: 'drawingTapeMeasure',
      code: 'TimeoutError',
    })
  })

  it('names the network failure by the code of its cause', () => {
    const refused = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }),
    })
    const error = measuringServiceUnreachable('drawingTapeSnapTargets', refused)
    expect(error.message).toBe('The measuring service could not be reached')
    expect(error.cause).toBe(refused)
    expect(upstreamContext(error)).toEqual({
      operation: 'drawingTapeSnapTargets',
      code: 'ECONNREFUSED',
    })
  })

  it('falls back to the error name when the cause carries no code', () => {
    const error = measuringServiceUnreachable('drawingTapeMeasure', new TypeError('fetch failed'))
    expect(upstreamContext(error)).toEqual({ operation: 'drawingTapeMeasure', code: 'TypeError' })
  })

  it('keeps the operation when the thrown value is not an error', () => {
    const error = measuringServiceUnreachable('drawingTapeMeasure', 'boom')
    expect(error.message).toBe('The measuring service could not be reached')
    expect(upstreamContext(error)).toEqual({ operation: 'drawingTapeMeasure' })
  })
})
