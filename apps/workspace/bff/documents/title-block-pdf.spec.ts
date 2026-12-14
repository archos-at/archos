/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { readUploadedTitleBlock } from './title-block-pdf'

const A3 = { width: 1191, height: 842 }

async function sheet(lines: { text: string; x: number; y: number }[]): Promise<File> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([A3.width, A3.height])
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (const line of lines) page.drawText(line.text, { x: line.x * A3.width, y: (1 - line.y) * A3.height, size: 9, font })
  return new File([new Uint8Array(await pdf.save())], 'A-102.pdf', { type: 'application/pdf' })
}

const BOX = { x: 0.7, y: 0.8, w: 0.29, h: 0.19 }

describe('readUploadedTitleBlock', () => {
  it('reads the code and the issue date from the title block of an uploaded PDF', async () => {
    const file = await sheet([
      { text: 'Nordbahnstrasse Housing', x: 0.72, y: 0.84 },
      { text: 'Index', x: 0.72, y: 0.9 },
      { text: 'B', x: 0.77, y: 0.9 },
      { text: 'Datum', x: 0.72, y: 0.93 },
      { text: '06.11.2026', x: 0.77, y: 0.93 },
      { text: 'Index D', x: 0.1, y: 0.1 },
    ])
    await expect(readUploadedTitleBlock(file, { box: BOX, timeoutMs: 30_000 })).resolves.toEqual({ code: 'B', issuedOn: '2026-11-06' })
  })

  it('reads nothing from a file that is no PDF', async () => {
    const file = new File(['Index B, Datum 06.11.2026'], 'A-102.pdf', { type: 'application/pdf' })
    await expect(readUploadedTitleBlock(file, { box: BOX })).resolves.toEqual({ code: null, issuedOn: null })
  })
})
