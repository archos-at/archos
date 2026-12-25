import { describe, expect, it } from 'vitest'
import { LEAD, readersAfter, YOU } from './readers'

describe('who reads an internal decision after somebody else is asked', () => {
  it('leaves out whoever only passed it on', () => {
    expect(readersAfter({ createdByName: 'Milan', questionByName: null }, 'Lena', 'Jonas')).toEqual(['Milan', 'Lena'])
  })

  it('keeps whoever wrote it, and says "you" first', () => {
    expect(readersAfter({ createdByName: 'Milan', questionByName: 'Jonas' }, LEAD, 'Jonas')).toEqual([YOU, 'Milan', LEAD])
  })

  it('names nobody twice', () => {
    expect(readersAfter({ createdByName: 'Lena', questionByName: 'Lena' }, 'Lena', 'Jonas')).toEqual(['Lena'])
  })
})
