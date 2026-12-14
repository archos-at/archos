/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { termSegments } from './term-segments'

describe('termSegments', () => {
  it('takes a regular-expression character as itself', () => {
    expect(termSegments('Pkt. 5.1.1 (a)', '(a) 5.1')).toEqual([
      { text: 'Pkt. ', match: false },
      { text: '5.1', match: true },
      { text: '.1 ', match: false },
      { text: '(a)', match: true },
    ])
  })
})
