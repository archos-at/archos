import { describe, expect, it } from 'vitest'
import { hasPages, surfaceOf } from './file-surface'
import { isTextFile } from './preview-types'

const pages = (converted: boolean, picture = false) => ({ kind: 'pages', converted, picture })

describe('the surface a file is shown on', () => {
  it.each([
    ['Grundriss EG.pdf', 'application/pdf', pages(false)],
    ['Grundriss EG.PDF', 'application/octet-stream', pages(false)],
    ['Ansicht Süd.webp', 'image/webp', pages(false, true)],
    ['Baustelle.JPG', 'image/jpeg', pages(false, true)],
    ['Scan Keller.png', 'application/octet-stream', pages(false, true)],
    ['Skizze.jpeg', '', pages(false, true)],
    ['Baubeschreibung.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pages(true)],
    ['Kosten.xlsx', 'application/octet-stream', pages(true)],
    ['Lageplan.dxf', 'image/vnd.dxf', pages(true)],
    ['Haus.ifc', 'application/octet-stream', { kind: 'model' }],
    ['Haus.ifczip', 'application/zip', { kind: 'model' }],
    ['Haus.ifc', 'text/plain', { kind: 'model' }],
    ['Vorlage.html', 'text/plain', { kind: 'text' }],
    ['Notizen.md', 'text/markdown', { kind: 'text' }],
    ['Raumbuch.csv', 'text/csv', { kind: 'text' }],
    ['Bericht.html', 'text/html', { kind: 'web' }],
    ['Logo.gif', 'image/gif', { kind: 'picture' }],
    ['Scan.tiff', 'image/tiff', { kind: 'picture' }],
    ['Foto.heic', 'image/heic', { kind: 'none' }],
    ['Archiv.zip', 'application/zip', { kind: 'none' }],
  ])('%s (%s)', (filename, contentType, surface) => {
    expect(surfaceOf({ filename, contentType })).toEqual(surface)
    expect(isTextFile({ filename, contentType })).toBe(surfaceOf({ filename, contentType }).kind === 'text')
  })

  it('gives every file with pages the tape, whatever it was before it became pages', () => {
    expect(hasPages({ filename: 'Lageplan.dxf', contentType: 'application/dxf' })).toBe(true)
    expect(hasPages({ filename: 'Protokoll.odt', contentType: null })).toBe(true)
    expect(hasPages({ filename: 'Haus.ifc', contentType: null })).toBe(false)
    expect(hasPages({ filename: 'Notizen.txt', contentType: 'text/plain' })).toBe(false)
    expect(surfaceOf({ filename: 'Notizen.txt', contentType: 'text/plain; charset=utf-8' })).toEqual({ kind: 'text' })
  })
})
