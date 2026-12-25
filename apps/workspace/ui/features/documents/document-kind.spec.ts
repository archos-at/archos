/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import {
  OFFICE_RENDITION_CONTENT_TYPES,
  OFFICE_RENDITION_EXTENSIONS,
} from '@/lib/documents/preview-types'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import {
  fileFormatMessage,
  inferDocumentKind,
  isPageFile,
  type FileFormatKey,
} from './document-kind'

describe('inferDocumentKind', () => {
  describe('tag-based inference (controlled vocabulary wins)', () => {
    it('prefers tags over filename heuristics', () => {
      expect(
        inferDocumentKind({ filename: 'grundriss_eg.pdf', tags: ['Bescheid'] })
      ).toBe('notice')
    })

    it('skips non-distinctive tags and keeps scanning', () => {
      expect(
        inferDocumentKind({ filename: 'x.pdf', tags: ['Brandschutz', 'Schnitt'] })
      ).toBe('section')
    })

    it('falls through to other signals when no tag matches', () => {
      expect(inferDocumentKind({ filename: 'gutachten.pdf', tags: ['Gutachten'] })).toBe('document')
    })
  })

  describe('content-type inference', () => {
    it('treats any image/* content type as a photo', () => {
      expect(inferDocumentKind({ filename: 'scan_001.tif', contentType: 'image/tiff' })).toBe('photo')
      expect(inferDocumentKind({ filename: 'baustelle', contentType: 'image/jpeg' })).toBe('photo')
    })

    it('reads an image named as a drawing or notice as that scan, like the same sheet as a PDF', () => {
      expect(inferDocumentKind({ filename: 'Grundriss_EG.jpg', contentType: 'image/jpeg' })).toBe('floorplan')
      expect(inferDocumentKind({ filename: 'Schnitt_A-A.png', contentType: 'image/png' })).toBe('section')
      expect(inferDocumentKind({ filename: 'Lageplan.jpg', contentType: 'image/jpeg' })).toBe('siteplan')
      expect(inferDocumentKind({ filename: 'Bescheid_scan.jpg', contentType: 'image/jpeg' })).toBe('notice')
    })

    it('keeps a photo whose name only contains the bare word "plan"', () => {
      expect(inferDocumentKind({ filename: 'IMG_plan_wall.jpg', contentType: 'image/jpeg' })).toBe('photo')
    })

    it('lets a Foto tag win over a drawing-like name', () => {
      expect(inferDocumentKind({ filename: 'Grundriss_EG.jpg', contentType: 'image/jpeg', tags: ['Foto'] })).toBe('photo')
    })
  })

  describe('filename heuristics', () => {
    it('reads no section into a construction phase or an average', () => {
      expect(inferDocumentKind({ filename: 'Bauabschnitt_2_Vertrag.pdf' })).not.toBe('section')
      expect(inferDocumentKind({ filename: 'Durchschnittswerte_U-Wert.pdf' })).not.toBe('section')
      expect(inferDocumentKind({ filename: 'Querschnitt_A-A.pdf' })).toBe('section')
    })

    it('detects floor plans', () => {
      expect(inferDocumentKind({ filename: 'Grundriss_EG.pdf' })).toBe('floorplan')
      expect(inferDocumentKind({ filename: 'floor-plan-L2.pdf' })).toBe('floorplan')
      expect(inferDocumentKind({ filename: 'einreichplan.pdf' })).toBe('floorplan')
    })

    it('detects sections and elevations', () => {
      expect(inferDocumentKind({ filename: 'Schnitt_A-A.pdf' })).toBe('section')
      expect(inferDocumentKind({ filename: 'ansicht-nord.pdf' })).toBe('section')
    })

    it('detects site plans before the generic plan pattern', () => {
      expect(inferDocumentKind({ filename: 'Lageplan_1-500.pdf' })).toBe('siteplan')
      expect(inferDocumentKind({ filename: 'site-plan.pdf' })).toBe('siteplan')
      expect(inferDocumentKind({ filename: 'Bebauungsplan_7769.pdf' })).toBe('siteplan')
      expect(inferDocumentKind({ filename: 'flaechenwidmung.pdf' })).toBe('siteplan')
    })

    it('detects official notices', () => {
      expect(inferDocumentKind({ filename: 'Baubescheid_2025.pdf' })).toBe('notice')
      expect(inferDocumentKind({ filename: 'baugenehmigung.pdf' })).toBe('notice')
    })

    it('detects photos by extension and name', () => {
      expect(inferDocumentKind({ filename: 'IMG_2041.jpeg' })).toBe('photo')
      expect(inferDocumentKind({ filename: 'baustellenfoto.pdf' })).toBe('photo')
    })
  })

  describe('format beats every other signal', () => {
    it('never draws a drawing for a format whose bytes cannot be one', () => {
      expect(inferDocumentKind({ filename: 'Projektplan.md' })).toBe('text')
      expect(inferDocumentKind({ filename: 'Sanierungsplanung.txt' })).toBe('text')
      expect(inferDocumentKind({ filename: 'Zeitplan.csv' })).toBe('sheet')
      expect(inferDocumentKind({ filename: 'Grundriss_Auszug.xlsx' })).toBe('sheet')
    })

    it('outranks an ingestion tag, exactly as the .ifc rule does', () => {
      expect(inferDocumentKind({ filename: 'auszug.md', tags: ['Grundriss'] })).toBe('text')
      expect(inferDocumentKind({ filename: 'raumbuch.csv', tags: ['Schnitt'] })).toBe('sheet')
      expect(inferDocumentKind({ filename: 'Grundriss EG.ifc', tags: ['Grundriss'] })).toBe('model')
    })

    it('reads the content type too, for a name that carries no extension', () => {
      expect(inferDocumentKind({ filename: 'Bauzeitplan', contentType: 'text/markdown' })).toBe('text')
      expect(inferDocumentKind({ filename: 'Bauzeitplan', contentType: 'text/csv' })).toBe('sheet')
      expect(
        inferDocumentKind({
          filename: 'Kostenplan',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
      ).toBe('sheet')
    })

    it('leaves the formats that really can be drawings to the heuristics', () => {
      expect(inferDocumentKind({ filename: 'Grundriss EG.pdf' })).toBe('floorplan')
      expect(inferDocumentKind({ filename: 'Lageplan.dwg' })).toBe('siteplan')
    })
  })
})

describe('fileFormatMessage', () => {
  const tDe = translatorFor(filesCopy, 'de')
  const label = (
    t: typeof tDe,
    file: { filename?: string | null; contentType?: string | null }
  ): string | null => {
    const message = fileFormatMessage(file)
    return message ? t(`preview.formats.${message.key}`, message.values) : null
  }

  it('trusts a known extension over a generic stored type', () => {
    expect(label(tDe, { filename: 'Plan.docx', contentType: 'application/octet-stream' })).toBe(
      'Word-Dokument'
    )
    expect(label(tDe, { filename: 'Plan.docx', contentType: null })).toBe('Word-Dokument')
  })

  it('falls back to a known type when the name has no extension, ignoring parameters and case', () => {
    expect(label(tDe, { filename: 'Protokoll', contentType: 'text/Markdown; charset=utf-8' })).toBe(
      'Markdown'
    )
  })

  it('names every office type and extension the BFF renders (preview-types.ts)', () => {
    for (const contentType of OFFICE_RENDITION_CONTENT_TYPES) {
      expect(fileFormatMessage({ filename: 'x', contentType })?.key, contentType).not.toMatch(
        /^(extension|raw)$/
      )
    }
    for (const ext of OFFICE_RENDITION_EXTENSIONS) {
      expect(fileFormatMessage({ filename: `x${ext}` })?.key, ext).not.toMatch(/^(extension|raw)$/)
    }
  })

  it('has a label for every format key in every dictionary', () => {
    const keys: FileFormatKey[] = [
      'pdf', 'word', 'excel', 'powerpoint', 'odText', 'odSpreadsheet', 'odPresentation', 'rtf',
      'csv', 'tsv', 'markdown', 'plainText', 'ifc', 'email', 'image', 'extension', 'raw',
    ]
    for (const files of Object.values(filesCopy.messages)) {
      for (const key of keys) {
        expect(typeof files.preview.formats[key], key).toBe('string')
      }
    }
  })
})

describe('a page the office writes in', () => {
  const page = { filename: 'Baubesprechung 12.md', contentType: 'text/markdown', authoredBy: 'user' }

  it('is a page, not a Markdown file', () => {
    expect(isPageFile(page)).toBe(true)
    expect(inferDocumentKind(page)).toBe('page')
    expect(inferDocumentKind({ ...page, filename: 'Grundriss EG.md' })).toBe('page')
    expect(fileFormatMessage(page)).toEqual({ key: 'page' })
    expect(translatorFor(filesCopy, 'de')('preview.formats.page')).toBe('Seite')
  })

  it.each([
    ['one the agent wrote', { ...page, authoredBy: 'agent' }],
    ['one whose author is not named', { filename: page.filename, contentType: page.contentType }],
    ['a mail thread', { ...page, mailThread: { id: 't1' } }],
    ['a PDF', { filename: 'Plan.pdf', contentType: 'application/pdf', authoredBy: 'user' }],
  ])('leaves %s what it was', (_what, file) => {
    expect(isPageFile(file)).toBe(false)
    expect(inferDocumentKind(file)).not.toBe('page')
    expect(fileFormatMessage(file)?.key).not.toBe('page')
  })
})
