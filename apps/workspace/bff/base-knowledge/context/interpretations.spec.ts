// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { interpretedEditions } from './interpretations'

const CODE = [
  { id: 'code-2019', workId: 'code', day: '2019-04-12' },
  { id: 'code-2023', workId: 'code', day: '2023-05-25' },
  { id: 'other-2023', workId: 'other', day: '2023-01-01' },
]
const note = (id: string, day: string | null, workId = 'notes') => ({ id, workId, day, interpretsWorkId: 'code' })

describe('interpretedEditions', () => {
  it('pairs a commentary with the edition current on the day it was written', () => {
    expect(interpretedEditions([note('notes-2019', '2019-04-12'), note('notes-2023', '2023-06-01')], CODE)).toEqual(
      new Map([
        ['notes-2019', 'code-2019'],
        ['notes-2023', 'code-2023'],
      ]),
    )
  })

  it('keeps only the newest commentary of one work for one edition', () => {
    expect(interpretedEditions([note('notes-2020', '2020-01-01'), note('notes-2021', '2021-01-01')], CODE)).toEqual(new Map([['notes-2021', 'code-2019']]))
  })

  it('lets two commentary works each explain the same edition', () => {
    expect(interpretedEditions([note('notes-2024', '2024-01-01'), note('guide-2024', '2024-01-01', 'guide')], CODE)).toEqual(
      new Map([
        ['notes-2024', 'code-2023'],
        ['guide-2024', 'code-2023'],
      ]),
    )
  })

  it('pairs nothing undated and nothing older than the first edition', () => {
    expect(interpretedEditions([note('undated', null), note('early', '2018-01-01')], CODE)).toEqual(new Map())
  })
})
