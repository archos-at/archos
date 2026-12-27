// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isHtmlViewSource } from './preview-types'

describe('isHtmlViewSource', () => {
  it.each([
    [{ contentType: 'text/html', filename: 'a.bin' }],
    [{ contentType: 'TEXT/HTML; charset=utf-8', filename: null }],
    [{ contentType: 'application/octet-stream', filename: 'Seite.HTML' }],
    [{ contentType: '', filename: 'seite.htm' }],
    [{ contentType: null, filename: 'seite.html' }],
  ])('opens %j as a view', (file) => expect(isHtmlViewSource(file)).toBe(true))

  it.each([
    [{ contentType: 'text/plain', filename: 'a.html' }],
    [{ contentType: 'application/pdf', filename: 'a.html' }],
    [{ contentType: 'image/svg+xml', filename: 'a.svg' }],
    [{ contentType: 'application/xhtml+xml', filename: 'a.xhtml' }],
    [{ contentType: 'application/octet-stream', filename: 'a.txt' }],
    [{ contentType: null, filename: null }],
    [{}],
  ])('does not open %j', (file) => expect(isHtmlViewSource(file)).toBe(false))
})
