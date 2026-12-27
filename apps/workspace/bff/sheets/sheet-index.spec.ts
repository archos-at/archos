// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { drawingKey, revisionRank, withLaterIndexes } from './sheet-index'
import type { SheetEntry } from './sheet-wire'

const sheet = (documentId: string, drawingNumber: string | null, revisionIndex: string | null): Omit<SheetEntry, 'laterIndex'> => ({
  documentId,
  documentName: `${documentId}.pdf`,
  page: 1,
  kind: 'drawing',
  view: 'floor_plan',
  storey: null,
  titleBlock: null,
  drawingNumber,
  revisionIndex,
  scale: null,
  sources: {},
})

describe('a drawing number is one sheet however it is spelled', () => {
  it('drops case, spaces and punctuation, and takes a short number too', () => {
    expect(drawingKey('EP-03')).toBe('ep03')
    expect(drawingKey('ep 03')).toBe('ep03')
    expect(drawingKey('Grundriss')).toBeNull()
    expect(drawingKey('A 1')).toBe('a1')
    expect(drawingKey('01')).toBe('01')
    expect(drawingKey(null)).toBeNull()
  })

  it('ranks a letter index against a letter, a number against a number', () => {
    expect(revisionRank('c')).toEqual({ kind: 'letter', value: 3 })
    expect(revisionRank('12')).toEqual({ kind: 'number', value: 12 })
    expect(revisionRank('C1')).toBeNull()
  })
})

describe('a sheet names the later index another document prints', () => {
  it('points the older sheet at the newest one and leaves the newest alone', () => {
    const listed = withLaterIndexes([
      sheet('a', 'EP-03', 'A'),
      sheet('c', 'EP 03', 'C'),
      sheet('b', 'ep-03', 'B'),
      sheet('x', 'EP-04', 'A'),
    ])

    expect(listed.map((entry) => entry.laterIndex?.documentId ?? null)).toEqual(['c', null, 'c', null])
    expect(listed[0].laterIndex).toEqual({ documentId: 'c', documentName: 'c.pdf', revisionIndex: 'C' })
  })

  it('says nothing when the indexes cannot be compared or the number was not read', () => {
    const listed = withLaterIndexes([
      sheet('a', 'EP-03', 'A'),
      sheet('b', 'EP-03', '2'),
      sheet('c', null, 'C'),
      sheet('d', 'EP-03', null),
    ])

    expect(listed.every((entry) => entry.laterIndex === null)).toBe(true)
  })

  it('does not take two short numbers for the same sheet', () => {
    expect(withLaterIndexes([sheet('a', '01', 'A'), sheet('b', '01', 'B')]).every((entry) => entry.laterIndex === null)).toBe(true)
  })

  it('never names a page of the same document', () => {
    expect(withLaterIndexes([sheet('a', 'EP-03', 'A'), sheet('a', 'EP-03', 'B')])[0].laterIndex).toBeNull()
  })
})
