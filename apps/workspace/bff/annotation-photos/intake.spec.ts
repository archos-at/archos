// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { admitPhoto, admitThumbnail } from './intake'
import { jpegOf, PHOTO_BYTES } from './photo-bytes.fixtures'
import { MAX_ANNOTATION_PHOTO_BYTES, MAX_ANNOTATION_THUMBNAIL_BYTES } from './wire'

describe('what a photo on an annotation may be', () => {
  it.each([
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
    ['webp', 'image/webp'],
  ] as const)('takes a %s photo by its bytes', async (kind, contentType) => {
    await expect(admitPhoto(PHOTO_BYTES[kind])).resolves.toEqual({ ok: true, contentType })
  })

  it('refuses a HEIC photo by name, so the writer is told to export it as JPEG', async () => {
    await expect(admitPhoto(PHOTO_BYTES.heic)).resolves.toEqual({ ok: false, reason: 'heic' })
  })

  it('refuses any other image and anything that is no image', async () => {
    await expect(admitPhoto(PHOTO_BYTES.gif)).resolves.toEqual({ ok: false, reason: 'not-an-image' })
    await expect(admitPhoto(PHOTO_BYTES.text)).resolves.toEqual({ ok: false, reason: 'not-an-image' })
  })

  it('takes a photo up to 10 MB and refuses one byte more, and an empty one', async () => {
    await expect(admitPhoto(jpegOf(MAX_ANNOTATION_PHOTO_BYTES))).resolves.toEqual({ ok: true, contentType: 'image/jpeg' })
    await expect(admitPhoto(jpegOf(MAX_ANNOTATION_PHOTO_BYTES + 1))).resolves.toEqual({ ok: false, reason: 'too-large' })
    await expect(admitPhoto(new Uint8Array(0))).resolves.toEqual({ ok: false, reason: 'empty' })
  })

  it('takes a small copy up to 256 KB of the same three types', async () => {
    await expect(admitThumbnail(jpegOf(MAX_ANNOTATION_THUMBNAIL_BYTES))).resolves.toEqual({ ok: true, contentType: 'image/jpeg' })
    await expect(admitThumbnail(jpegOf(MAX_ANNOTATION_THUMBNAIL_BYTES + 1))).resolves.toEqual({ ok: false, reason: 'thumbnail-unusable' })
    await expect(admitThumbnail(PHOTO_BYTES.heic)).resolves.toEqual({ ok: false, reason: 'thumbnail-unusable' })
  })
})
