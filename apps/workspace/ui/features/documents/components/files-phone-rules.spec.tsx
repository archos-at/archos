import { describe, expect, it } from 'vitest'
import { emptyTally } from '../lib/folder-knowledge'
import { everythingRead } from './folder-brief'

describe('Dateien on a phone', () => {
  it('the folder disclosure has nothing to say when everything is read', () => {
    const read = { ...emptyTally(), total: 2, readable: 2 }
    expect(everythingRead(read)).toBe(true)
    expect(everythingRead({ ...read, readable: 1, reading: 1 })).toBe(false)
    expect(everythingRead({ ...read, readable: 1, failed: 1 })).toBe(false)
    expect(everythingRead({ ...read, readable: 1, held: 1 })).toBe(false)
    expect(everythingRead({ ...read, total: 3, unindexed: 1 })).toBe(true)
  })
})
