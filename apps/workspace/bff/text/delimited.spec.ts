/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest'
import { parseDelimited, sniffDelimiter } from './delimited'

describe('sniffDelimiter', () => {
  it('picks the semicolon a German Excel export uses', () => {
    expect(sniffDelimiter('Bauteil;U-Wert;Norm\nAußenwand;0,20;OIB-6\n')).toBe(';')
  })

  it.each([
    ['1;123,45;456,78;300,12\n2;124,10;457,02;301,00\n', ';'],
    ['12,5;3,4\n', ';'],
    ['1\t123,45\t456,78\n', '\t'],
    ['1,2,3\n4,5,6\n', ','],
    ['1,2,"rot; matt"\n3,4,"blau; glatt"\n', ','],
    ['1,Tür; links\n2,Tür; rechts\n', ','],
  ])('tells decimal commas from separators where no header row helps: %j', (csv, delimiter) => {
    expect(sniffDelimiter(csv)).toBe(delimiter)
  })

  it('is not fooled by commas inside a prose column', () => {
    const csv = 'id;note\n1;"a, b, c, d"\n2;"e, f, g, h"\n'
    expect(sniffDelimiter(csv)).toBe(';')
  })
})

describe('parseDelimited', () => {
  it('reads quoted fields containing the delimiter, newlines and doubled quotes', () => {
    const csv = 'a,b\n"x,y","line1\nline2"\n"he said ""hi""",z\n'
    expect(parseDelimited(csv, { delimiter: ',' }).rows).toEqual([
      ['a', 'b'],
      ['x,y', 'line1\nline2'],
      ['he said "hi"', 'z'],
    ])
  })

  it('strips a BOM instead of welding it to the first header cell', () => {
    const { rows } = parseDelimited('\uFEFFBauteil,U-Wert\nWand,0.20\n')
    expect(rows[0]).toEqual(['Bauteil', 'U-Wert'])
  })

  it('absorbs CRLF and a trailing newline without inventing an empty row', () => {
    expect(parseDelimited('a,b\r\n1,2\r\n').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('keeps ragged rows rather than refusing the file', () => {
    expect(parseDelimited('a,b,c\n1,2\n').rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '2'],
    ])
  })

  it('reports truncation at the row cap, because a silent cut reads as the end of the file', () => {
    const csv = Array.from({ length: 20 }, (_, i) => `${i},x`).join('\n')
    const { rows, truncated } = parseDelimited(csv, { delimiter: ',', maxRows: 5 })
    expect(rows).toHaveLength(5)
    expect(truncated).toBe(true)
  })

  it.each([2, 5])('does not report truncation for a file that fits into %i rows', (maxRows) => {
    expect(parseDelimited('a,b\n1,2\n', { maxRows }).truncated).toBe(false)
  })

  it('keeps an empty trailing field, which is a real empty cell', () => {
    expect(parseDelimited('a,b,c\n1,,3\n', { delimiter: ',' }).rows[1]).toEqual(['1', '', '3'])
  })
})
