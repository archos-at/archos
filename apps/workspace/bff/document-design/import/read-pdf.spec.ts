/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { readPdfFile } from './read-pdf'

const stream = (entries: string, content: string) => `<< ${entries} /Length ${content.length} >>\nstream\n${content}\nendstream`

/** One A4 page drawn by `content`, with a form named Letterhead it may draw. */
function pdf(content: string, letterhead = ''): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> /XObject << /Letterhead 6 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('', content),
    stream('/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << >>', letterhead),
  ]
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join('')
  return new TextEncoder().encode(`%PDF-1.4\n${body}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF\n`)
}

const TEXT = 'BT /F1 11 Tf 50 700 Td (Sehr geehrte Damen und Herren) Tj ET'

describe('the colour a PDF sets its text in', () => {
  it.each([
    ['a band drawn before it', pdf(`q 0.8 0 0 rg 0 800 595 42 re f Q ${TEXT}`)],
    ['a letterhead drawn before it', pdf(`/Letterhead Do ${TEXT}`, '0.8 0 0 rg 0 800 595 42 re f')],
  ])('is not the colour of %s', async (_, bytes) => {
    const reading = await readPdfFile('Brief.pdf', bytes)
    expect(reading.slots.get('color.text')?.value).toBe('#000000')
    expect(reading.slots.get('type.print.body.size')?.value).toBe(11)
  })

  it('is the colour set for it', async () => {
    const reading = await readPdfFile('Brief.pdf', pdf(`0.8 0 0 rg q ${TEXT} Q`))
    expect(reading.slots.get('color.text')?.value).toBe('#cc0000')
  })
})
