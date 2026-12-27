import { describe, expect, it } from 'vitest'
import {
  pagePictureType,
  DRAWING_RENDITION_CONTENT_TYPES,
  DRAWING_RENDITION_EXTENSIONS,
  INLINE_PREVIEW_CONTENT_TYPES,
  OFFICE_RENDITION_CONTENT_TYPES,
  OFFICE_RENDITION_EXTENSIONS,
  RENDITION_INDEXED_EXTENSIONS,
  TEXT_PREVIEW_CONTENT_TYPES,
  isInlinePreviewable,
  isIndexedFromRendition,
  isDrawingRenditionSource,
  isOfficeRenditionSource,
  isRenditionSource,
  storedContentType,
} from './preview-types'

describe('the preview content-type lists', () => {
  it('never serves user-uploaded HTML as text from this origin', () => {
    expect([...TEXT_PREVIEW_CONTENT_TYPES]).not.toContain('text/html')
  })

  it('matches case-insensitively and tolerates whitespace, because content types arrive as headers', () => {
    expect(isInlinePreviewable('APPLICATION/PDF')).toBe(true)
    expect(isInlinePreviewable(' image/png ')).toBe(true)
    expect(
      isInlinePreviewable('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    ).toBe(false)
    expect(isInlinePreviewable(null)).toBe(false)
    expect(isInlinePreviewable(undefined)).toBe(false)
  })

  it('keeps the two lists disjoint — a type is served one way or the other', () => {
    const inline = new Set<string>(INLINE_PREVIEW_CONTENT_TYPES)
    for (const type of TEXT_PREVIEW_CONTENT_TYPES) expect(inline.has(type)).toBe(false)
  })
})

describe('isOfficeRenditionSource', () => {
  it('recognises an office file by its stored type', () => {
    expect(
      isOfficeRenditionSource({
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        filename: 'Baubeschreibung',
      })
    ).toBe(true)
    expect(isOfficeRenditionSource({ contentType: 'application/vnd.ms-excel; charset=binary' })).toBe(true)
  })

  it('recognises one by its extension when the stored type is empty or generic', () => {
    expect(isOfficeRenditionSource({ contentType: null, filename: 'Kosten.XLSX' })).toBe(true)
    expect(isOfficeRenditionSource({ contentType: 'application/octet-stream', filename: 'Präsentation.pptx' })).toBe(
      true
    )
    expect(isOfficeRenditionSource({ filename: 'piloti/doc-1/bericht.docx' })).toBe(true)
    expect(isOfficeRenditionSource({ filename: 'protokoll.odt' })).toBe(true)
    expect(isOfficeRenditionSource({ filename: 'brief.rtf' })).toBe(true)
  })

  it('leaves everything that is shown some other way alone', () => {
    expect(isOfficeRenditionSource({ contentType: 'application/pdf', filename: 'plan.pdf' })).toBe(false)
    expect(isOfficeRenditionSource({ contentType: 'text/csv', filename: 'katalog.csv' })).toBe(false)
    expect(isOfficeRenditionSource({ contentType: 'image/png', filename: 'foto.png' })).toBe(false)
    expect(isOfficeRenditionSource({ filename: 'haus.ifc' })).toBe(false)
    expect(isOfficeRenditionSource({ filename: 'docx' })).toBe(false)
    expect(isOfficeRenditionSource({})).toBe(false)
  })

  it('never overlaps the inline list, so a stored PDF is never re-rendered', () => {
    const inline = new Set<string>(INLINE_PREVIEW_CONTENT_TYPES)
    for (const type of OFFICE_RENDITION_CONTENT_TYPES) expect(inline.has(type)).toBe(false)
  })
})

describe('isIndexedFromRendition', () => {
  it('covers Word, presentations and the spreadsheets with no extractor of their own', () => {
    for (const name of [
      'Bericht.docx',
      'Makro.DOCM',
      'alt.doc',
      'protokoll.odt',
      'brief.rtf',
      'Vortrag.pptx',
      'Vortrag.pptm',
      'alt.ppt',
      'folien.odp',
      'alt.xls',
      'tabelle.ods',
      'Katasterauszug.DXF',
    ])
      expect(isIndexedFromRendition(name), name).toBe(true)
  })

  it('keeps .xlsx and .xlsm on their own extractor, and ignores non-office files', () => {
    for (const name of ['Kosten.xlsx', 'Makro.xlsm', 'plan.pdf', 'haus.ifc', 'docx', '', null, undefined])
      expect(isIndexedFromRendition(name), String(name)).toBe(false)
  })

  it('is a subset of the formats that have a rendition at all', () => {
    const rendered = new Set<string>([...OFFICE_RENDITION_EXTENSIONS, ...DRAWING_RENDITION_EXTENSIONS])
    for (const ext of RENDITION_INDEXED_EXTENSIONS) expect(rendered.has(ext), ext).toBe(true)
  })
})

describe('isDrawingRenditionSource and isRenditionSource', () => {
  it('recognises a DXF by its extension or by any of its types', () => {
    expect(isDrawingRenditionSource({ filename: 'Katasterauszug Mödling.dxf' })).toBe(true)
    expect(isDrawingRenditionSource({ filename: 'LAGEPLAN.DXF', contentType: 'application/octet-stream' })).toBe(true)
    for (const contentType of DRAWING_RENDITION_CONTENT_TYPES) {
      expect(isDrawingRenditionSource({ contentType, filename: 'ohne-endung' }), contentType).toBe(true)
    }
  })

  it('is no office file, and every rendition source is one or the other', () => {
    expect(isOfficeRenditionSource({ filename: 'plan.dxf' })).toBe(false)
    expect(isDrawingRenditionSource({ filename: 'bericht.docx' })).toBe(false)
    expect(isRenditionSource({ filename: 'plan.dxf' })).toBe(true)
    expect(isRenditionSource({ filename: 'bericht.docx' })).toBe(true)
    expect(isRenditionSource({ filename: 'haus.ifc' })).toBe(false)
    expect(isRenditionSource({ filename: 'plan.dwg' })).toBe(false)
  })

  it('never overlaps the inline list, so a drawing is never served as an image', () => {
    const inline = new Set<string>(INLINE_PREVIEW_CONTENT_TYPES)
    for (const type of DRAWING_RENDITION_CONTENT_TYPES) expect(inline.has(type)).toBe(false)
  })
})

describe('storedContentType', () => {
  it('stores a DXF as application/dxf whatever the browser called it, so nothing takes it for a picture', () => {
    expect(storedContentType({ name: 'Kataster.dxf', type: 'image/vnd.dxf' })).toBe('application/dxf')
    expect(storedContentType({ name: 'Kataster.DXF', type: '' })).toBe('application/dxf')
  })

  it('names an untyped picture by its ending, so it is shown and measured as a page', () => {
    expect(storedContentType({ name: 'Scan.PNG', type: '' })).toBe('image/png')
    expect(storedContentType({ name: 'Foto.jpg', type: 'application/octet-stream' })).toBe('image/jpeg')
    expect(storedContentType({ name: 'Skizze.webp', type: 'application/octet-stream' })).toBe('image/webp')
  })

  it('keeps a type the upload stated, and an untyped file that is no picture untyped', () => {
    expect(storedContentType({ name: 'Plan.png', type: 'application/pdf' })).toBe('application/pdf')
    expect(storedContentType({ name: 'Pläne.zip', type: 'application/octet-stream' })).toBe('application/octet-stream')
    expect(storedContentType({ name: 'Notiz', type: '' })).toBeNull()
  })
})

describe('pagePictureType', () => {
  it('names a JPG, PNG or WebP by the one type it is served as', () => {
    expect(pagePictureType('image/jpg')).toBe('image/jpeg')
    expect(pagePictureType(' Image/JPEG ')).toBe('image/jpeg')
    expect(pagePictureType('image/png')).toBe('image/png')
    expect(pagePictureType('image/webp')).toBe('image/webp')
  })

  it('takes no other type, nor one with anything after it', () => {
    expect(pagePictureType('image/gif')).toBeNull()
    expect(pagePictureType('image/svg+xml')).toBeNull()
    expect(pagePictureType('image/png;x=1,text/html')).toBeNull()
    expect(pagePictureType('constructor')).toBeNull()
    expect(pagePictureType(null)).toBeNull()
  })
})
