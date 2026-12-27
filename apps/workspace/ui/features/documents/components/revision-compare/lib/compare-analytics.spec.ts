/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { captureRevisionCompared, fileTypeOf } from './compare-analytics'

const capture = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: capture }))

beforeEach(() => {
  capture.mockReset()
})

describe('captureRevisionCompared', () => {
  it('names the mode and the extension, never the file name', () => {
    captureRevisionCompared('swipe', 'Grundriss_C.PDF')
    expect(capture).toHaveBeenCalledWith('revision_compared', { mode: 'swipe', file_type: 'pdf' })
  })

  it.each([
    ['plan.dwg.dxf', 'dxf'],
    ['README', 'none'],
    ['trailing.', 'none'],
  ])('reads %s as %s', (name, type) => expect(fileTypeOf(name)).toBe(type))
})
