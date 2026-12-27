// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { MAX_ANNOTATION_PHOTO_BYTES, MAX_ANNOTATION_THUMBNAIL_BYTES } from '@/lib/annotation-photos/wire'
import { fitWithin, photoFilesOf, preparePhoto, type Reencode } from './annotation-photo'

const file = (name: string, type: string, size = 64): File => new File([new Uint8Array(size)], name, { type })
const blob = (size: number): Blob => new Blob([new Uint8Array(size)], { type: 'image/jpeg' })
const smallCopy: Reencode = async (_source, edge) => blob(edge === 480 ? 8_000 : 2_000_000)

describe('which files are photos', () => {
  it('keeps pictures, HEIC by name too, and leaves a PDF out', () => {
    const picked = [file('site.jpg', 'image/jpeg'), file('IMG_0042.HEIC', ''), file('plan.pdf', 'application/pdf'), file('screen.png', 'image/png')]
    expect(photoFilesOf(picked).map((photo) => photo.name)).toEqual(['site.jpg', 'IMG_0042.HEIC', 'screen.png'])
  })

  it('fits a photo inside an edge without growing a small one', () => {
    expect(fitWithin(8000, 6000, 4096)).toEqual({ width: 4096, height: 3072 })
    expect(fitWithin(300, 200, 480)).toEqual({ width: 300, height: 200 })
  })
})

describe('making a photo ready to send', () => {
  it('sends a JPEG as it is, with a small copy for the thread', async () => {
    const photo = file('site.jpg', 'image/jpeg')

    const prepared = await preparePhoto(photo, { reencode: smallCopy })

    expect(prepared).toEqual({ ok: true, photo, thumbnail: expect.any(Blob) })
  })

  it('turns a HEIC photo into a JPEG where the browser can, and refuses it clearly where it cannot', async () => {
    const jpeg = file('IMG_0042.jpg', 'image/jpeg')
    const convertHeic = vi.fn(async () => jpeg)

    expect(await preparePhoto(file('IMG_0042.HEIC', 'image/heic'), { reencode: smallCopy, convertHeic })).toMatchObject({ ok: true, photo: jpeg })
    expect(convertHeic).toHaveBeenCalledWith(expect.any(File), 'IMG_0042.jpg')
    expect(await preparePhoto(file('IMG_0042.HEIC', 'image/heic'), { reencode: smallCopy, convertHeic: async () => null })).toEqual({
      ok: false,
      reason: 'heic',
    })
  })

  it('refuses a GIF', async () => {
    expect(await preparePhoto(file('anim.gif', 'image/gif'), { reencode: smallCopy })).toEqual({ ok: false, reason: 'not-an-image' })
  })

  it('makes a photo over 10 MB smaller, and refuses one that stays too large', async () => {
    const huge = file('pano.png', 'image/png', MAX_ANNOTATION_PHOTO_BYTES + 1)

    const shrunk = await preparePhoto(huge, { reencode: smallCopy })
    expect(shrunk.ok && shrunk.photo.size).toBe(2_000_000)

    const stubborn: Reencode = async () => blob(MAX_ANNOTATION_PHOTO_BYTES + 1)
    expect(await preparePhoto(huge, { reencode: stubborn })).toEqual({ ok: false, reason: 'too-large' })
  })

  it('leaves out a small copy the browser could not make small enough, so the thread shows the photo itself', async () => {
    const bulky: Reencode = async () => blob(MAX_ANNOTATION_THUMBNAIL_BYTES + 1)
    expect(await preparePhoto(file('site.webp', 'image/webp'), { reencode: bulky })).toMatchObject({ ok: true, thumbnail: null })
    expect(await preparePhoto(file('site.webp', 'image/webp'), { reencode: async () => null })).toMatchObject({ ok: true, thumbnail: null })
  })
})
