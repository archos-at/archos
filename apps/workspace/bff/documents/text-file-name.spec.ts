// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { surfaceOf } from './file-surface'
import { passageForReader, passageInWords } from './passage-in-words'
import { isTextFileName, pageForReader } from './text-file-name'

describe('a file read as text has no pages a reader knows', () => {
  it.each(['Protokoll.md', 'NOTIZ.MD', 'Mail.txt', 'Räume.csv'])('knows %s by its name', (fileName) => {
    expect(isTextFileName(fileName)).toBe(true)
    expect(pageForReader(fileName, 2)).toBeUndefined()
  })

  it.each(['Plan.pdf', 'Baubeschreibung.docx', 'Flächen.xlsx', 'Ohne Endung', undefined])('leaves the page of %s', (fileName) => {
    expect(isTextFileName(fileName)).toBe(false)
    expect(pageForReader(fileName, 2)).toBe(2)
  })

  it.each(['md', 'txt', 'csv', 'pdf', 'docx', 'xlsx', 'pptx', 'html', 'json', 'png', 'jpg', 'webp', 'ifc', 'bcf', 'dxf', 'eml', 'zip'])('says of .%s what the viewer opens it as', (ending) => {
    const filename = `Datei.${ending}`
    expect(isTextFileName(filename)).toBe(surfaceOf({ filename, contentType: mimeTypeForFileName(filename) }).kind === 'text')
  })

  it('reads the marks of a Markdown passage as plain words, and no other file', () => {
    expect(passageInWords('Protokoll.md', '## **Frist** [Plan](/app/files/1)')).toBe('Frist Plan')
    expect(passageInWords('Mail.txt', '## **Frist**')).toBe('## **Frist**')
    expect(passageInWords('Protokoll.md', '---')).toBe('---')
  })

  it('shows a passage found in a page without marks and without a page number', () => {
    expect(passageForReader('Protokoll.md', { text: '**Frist** 3. Mai', page: 2 })).toEqual({ text: 'Frist 3. Mai', page: null })
    expect(passageForReader('Plan.pdf', { text: 'REI 90', page: 2 })).toEqual({ text: 'REI 90', page: 2 })
  })
})
