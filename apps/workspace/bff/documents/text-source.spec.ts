// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isTextFileName, pageForReader, passageForReader, passageInWords } from './text-source'

describe('a file read as text has no pages a reader knows', () => {
  it.each(['Protokoll.md', 'NOTIZ.MD', 'Mail.txt', 'Räume.csv'])('knows %s by its name', (fileName) => {
    expect(isTextFileName(fileName)).toBe(true)
    expect(pageForReader(fileName, 2)).toBeUndefined()
  })

  it.each(['Plan.pdf', 'Baubeschreibung.docx', 'Flächen.xlsx', 'Ohne Endung', undefined])('leaves the page of %s', (fileName) => {
    expect(isTextFileName(fileName)).toBe(false)
    expect(pageForReader(fileName, 2)).toBe(2)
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
