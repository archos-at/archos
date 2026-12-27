import { describe, expect, it } from 'vitest'
import { addressIn } from './link-address'

const DOC = '0f8fad5b-d9cb-469f-a165-70867728950e'

describe('addressIn', () => {
  it.each([
    ['example.com/plan', 'https://example.com/plan'],
    [' https://example.com ', 'https://example.com'],
    ['mailto:office@example.com', 'mailto:office@example.com'],
    [`/app/projects/p1/files?doc=${DOC}`, `/app/projects/p1/files?doc=${DOC}`],
  ])('takes %s as an address', (typed, address) => {
    expect(addressIn(typed)).toBe(address)
  })

  it.each(['Besprechung 7', 'Fassade', '', '//evil.example', 'javascript:alert(1)', 'Haus B.1'])('leaves %s to the search', (typed) => {
    expect(addressIn(typed)).toBeNull()
  })
})
