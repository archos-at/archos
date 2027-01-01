import { describe, expect, it } from 'vitest'
import { passageAround } from './passages'
import { quoteFound } from './quote'

const filler = 'Lorem ipsum dolor sit amet. '.repeat(2_000)

describe('passageAround', () => {
  it('cuts the page to the text around the quote', () => {
    const passage = passageAround('In force since 1 May 2023', `${filler}Part 2. In force since 1 May 2023, except point 2.2.${filler}`)
    expect(passage).toContain('Part 2. In force since 1 May 2023, except point 2.2.')
    expect(passage!.length).toBeLessThan(6_100)
  })

  it('finds a quote the page writes with other spaces and hyphens, with text on both sides', () => {
    const passage = passageAround('the building regulation applies', `${filler}Here the buil-\nding  regu\u00adlation applies to all.${filler}`)
    expect(quoteFound('the building regulation applies', passage!)).toBe(true)
    expect(passage!.length).toBeLessThan(6_600)
  })

  it('tries the longest passage too, for a quote the page spreads over more than half of it', () => {
    const passage = passageAround('the building regulation applies', `the building${' '.repeat(40_000)}regulation applies`)
    expect(quoteFound('the building regulation applies', passage!)).toBe(true)
  })

  it('answers nothing for a quote the page does not hold', () => {
    expect(passageAround('the building regulation applies', filler)).toBeNull()
  })
})
