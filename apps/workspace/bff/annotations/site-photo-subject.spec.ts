// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isSitePhoto } from './site-photo-subject'

describe('isSitePhoto', () => {
  it('takes a photo from the camera or the phone', () => {
    expect(isSitePhoto({ contentType: 'image/jpeg', filename: 'Baustelle 2026-06-14 09-12-03.jpg' })).toBe(true)
    expect(isSitePhoto({ contentType: 'image/png', filename: 'Decke_OG2.PNG' })).toBe(true)
    expect(isSitePhoto({ contentType: 'image/webp', filename: 'photo' })).toBe(true)
  })

  it('never takes a report or a drawing, whatever type it claims', () => {
    expect(isSitePhoto({ contentType: 'application/pdf', filename: 'Brandschutzkonzept.pdf' })).toBe(false)
    expect(isSitePhoto({ contentType: 'image/png', filename: 'Brandschutzkonzept_Wohnbau-Nord.pdf' })).toBe(false)
    expect(isSitePhoto({ contentType: 'image/svg+xml', filename: 'Lageplan.svg' })).toBe(false)
    expect(isSitePhoto({ contentType: null, filename: 'Foto.jpg' })).toBe(false)
  })
})
