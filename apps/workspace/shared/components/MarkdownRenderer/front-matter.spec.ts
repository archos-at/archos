import { describe, expect, it } from 'vitest'
import { stripFrontMatter } from './front-matter'

const HEAD = '---\ntopic: Zweiter Fluchtweg\nverdict:\n  value: REI 60\ntakeaways:\n  - text: Treppenhaus\n---\n'

describe('stripFrontMatter', () => {
  it('drops a leading front matter and keeps the answer', () => {
    expect(stripFrontMatter(`${HEAD}\n**Die Außentreppe** ist in A2 auszuführen.`)).toBe(
      '**Die Außentreppe** ist in A2 auszuführen.'
    )
  })

  it('leaves an answer without front matter exactly as it is', () => {
    const legacy = 'Ja.\n\n---\n\nDetails folgen.'
    expect(stripFrontMatter(legacy)).toBe(legacy)
    expect(stripFrontMatter(legacy, true)).toBe(legacy)
  })

  it('keeps a thematic break that opens prose, which is no front matter', () => {
    const prose = '---\nDie Außentreppe ist zulässig.\n\n---\nWeiter.'
    expect(stripFrontMatter(prose)).toBe(prose)
  })

  it('holds an unclosed front matter back while it streams, and shows it once the answer settled unclosed', () => {
    const open = '---\ntopic: Zweiter Fluchtweg\nsumm'
    expect(stripFrontMatter(open, true)).toBe('')
    expect(stripFrontMatter('---\n', true)).toBe('')
    expect(stripFrontMatter(open)).toBe(open)
  })
})
