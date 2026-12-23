import { describe, expect, it } from 'vitest'
import { editsToTake } from './page-merge'

const merged = (base: string, mine: string, theirs: string): string => {
  const [b, m, t] = [base, mine, theirs].map((text) => text.split(' ').filter(Boolean)) as [string[], string[], string[]]
  const result = [...m]
  for (const { from, to, blocks } of editsToTake(b, m, t).toReversed()) result.splice(from, to - from, ...blocks.map((at) => t[at] as string))
  return result.join(' ')
}

describe('taking over what others wrote', () => {
  it.each([
    ['nothing changed', 'a b c', 'a b c', 'a b c', 'a b c'],
    ['only they changed one', 'a b c', 'a b c', 'a B c', 'a B c'],
    ['only I changed one', 'a b c', 'a B c', 'a b c', 'a B c'],
    ['each changed another', 'a b c', 'A b c', 'a b C', 'A b C'],
    ['neighbours changed', 'a b c', 'A b c', 'a B c', 'A B c'],
    ['they added at the end while I write above', 'a b', 'a x b', 'a b y', 'a x b y'],
    ['they added above what I write', 'a b', 'a B', 'x a b', 'x a B'],
    ['they took one out', 'a b c', 'a b C', 'a c', 'a C'],
    ['both wrote the same', 'a b', 'a B', 'a B', 'a B'],
    ['both changed the same one: both stay', 'a b c', 'a mine c', 'a theirs c', 'a mine theirs c'],
    ['they deleted what I changed: mine stays', 'a b c', 'a mine c', 'a c', 'a mine c'],
    ['I deleted what they changed: theirs comes back', 'a b c', 'a c', 'a theirs c', 'a theirs c'],
    ['both added at one place: both stay', 'a b', 'a mine b', 'a theirs b', 'a mine theirs b'],
    ['an empty page both start', '', 'mine', 'theirs', 'mine theirs'],
    ['several places', 'a b c d e', 'a b1 c d e m', 'x a b c d1 e', 'x a b1 c d1 e m'],
  ])('%s', (_name, base, mine, theirs, expected) => {
    expect(merged(base, mine, theirs)).toBe(expected)
  })
})
