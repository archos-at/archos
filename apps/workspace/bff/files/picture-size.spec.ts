import { describe, expect, it } from 'vitest'
import { jpegSize, pngSize } from './picture-size'

const PNG = new Uint8Array(33)
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
new DataView(PNG.buffer).setUint32(16, 640)
new DataView(PNG.buffer).setUint32(20, 160)

const JPEG = new Uint8Array([
  ...[0xff, 0xd8],
  ...[0xff, 0xc4, 0x00, 0x04, 0x01, 0x02],
  ...[0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0xa0, 0x02, 0x80, 0x01, 0x01, 0x11, 0x00],
])

describe('the size a picture states', () => {
  it('reads it from a PNG and from the frame of a JPEG', () => {
    expect(pngSize(PNG)).toEqual({ width: 640, height: 160 })
    expect(jpegSize(JPEG)).toEqual({ width: 640, height: 160 })
  })

  it('reads none from another kind of file', () => {
    expect([jpegSize(PNG), pngSize(JPEG), pngSize(new Uint8Array(40)), jpegSize(new Uint8Array(40)), jpegSize(new Uint8Array())]).toEqual([null, null, null, null, null])
  })
})
