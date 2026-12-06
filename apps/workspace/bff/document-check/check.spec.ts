import { describe, expect, it } from 'vitest'
import { checkExcerpt, checkInstruction, checkMessage, documentCheckConversationId } from './check'
import { documentCheckId } from './settings'

describe('document check ids', () => {
  it('derive one id per document version, and a conversation id in the app shape', () => {
    expect(documentCheckId('d', 'v1')).toBe(documentCheckId('d', 'v1'))
    expect(documentCheckId('d', 'v1')).not.toBe(documentCheckId('d', 'v2'))
    expect(documentCheckConversationId(documentCheckId('d', 'v1'))).toMatch(/^s_[0-9a-f_]{36}$/)
  })
})

describe('checkInstruction', () => {
  const text = checkInstruction({ id: 'd-1', name: 'Brandschutzkonzept.pdf' }, 'de')

  it('is English and names the goal, not the reading tools, the cap, the silence and that nobody answers', () => {
    expect(text).toContain('Brandschutzkonzept.pdf')
    expect(text).toContain('2 to 4 load-bearing facts')
    expect(text).not.toContain('read_passage')
    expect(text).not.toContain('list_files')
    expect(text).toContain('canvas__mark')
    expect(text).toContain('"Agrees"')
    expect(text).toContain('do not ask anything')
    expect(text).not.toMatch(/[äöüß]/i)
  })

  it('names the person’s language for the marks, never the language the document prints', () => {
    expect(text).toContain('in German: the body and the basis of each mark')
    expect(checkInstruction({ id: 'd-1', name: 'Brandschutzkonzept.pdf' }, 'en')).toContain(
      'in English: the body'
    )
  })

  it('cites a spreadsheet row by the number the passage prints for it', () => {
    expect(text).toContain(
      'a spreadsheet row by the number its Row column prints, never by counting'
    )
  })

  it('never calls a file a plan', () => {
    expect(text.toLowerCase()).not.toMatch(/\bplan\b/)
  })
})

describe('checkMessage', () => {
  it('says what was checked, lists the findings and that it is no check against regulations', () => {
    const message = checkMessage(
      { documentName: 'Konzept.pdf', marks: [{ page: 3, body: 'elf gegen zehn' }] },
      'de'
    )

    expect(message).toContain('Eine Stelle ist')
    expect(message).toContain('1. S. 3: elf gegen zehn')
    expect(message).toContain('keine Prüfung gegen Vorschriften')
    expect(checkExcerpt([{ page: 3, body: 'elf gegen zehn' }], 'de')).toBe('S. 3: elf gegen zehn')
    expect(checkExcerpt([], 'de')).toBeNull()
  })

  it('is written in the person’s language', () => {
    const marks = [
      { page: 3, body: 'eleven against ten' },
      { page: 4, body: 'two doors' },
    ]
    const message = checkMessage({ documentName: 'Concept.pdf', marks }, 'en')

    expect(message).toContain('2 places are marked on the document as a proposal')
    expect(message).toContain('1. p. 3: eleven against ten')
    expect(message).toContain('no check against regulations')
    expect(message).not.toMatch(/Stelle|Prüfung/)
    expect(checkExcerpt(marks, 'en')).toBe('p. 3: eleven against ten')
  })
})
