/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { parsePhotoCapture } from './photo-capture'

describe('parsePhotoCapture', () => {
  it('keeps the facts that are valid and drops the rest', () => {
    expect(parsePhotoCapture({ captured_at: '2026-03-14T09:21:00', latitude: 'north', camera: '' })).toEqual({
      capturedAt: '2026-03-14T09:21:00',
    })
  })

  it('keeps coordinates only when both are finite numbers in range', () => {
    expect(parsePhotoCapture({ latitude: 47.07, longitude: 15.44 })).toEqual({ latitude: 47.07, longitude: 15.44 })
    expect(parsePhotoCapture({ latitude: 47.07 })).toBeNull()
    expect(parsePhotoCapture({ longitude: 15.44, camera: 'X' })).toEqual({ camera: 'X' })
    expect(parsePhotoCapture({ latitude: Number.NaN, longitude: 15.44 })).toBeNull()
    expect(parsePhotoCapture({ latitude: Number.POSITIVE_INFINITY, longitude: 15.44 })).toBeNull()
    expect(parsePhotoCapture({ latitude: 91, longitude: 15.44 })).toBeNull()
    expect(parsePhotoCapture({ latitude: 47.07, longitude: -181 })).toBeNull()
  })
})
