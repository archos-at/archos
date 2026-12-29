/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { de } from './dictionaries/de'
import { en } from './dictionaries/en'

function strings(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]]
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) => strings(value, path ? `${path}.${key}` : key))
  }
  return []
}

const paths = (found: [string, string][]): string[] => found.map(([path]) => path)

describe('an ellipsis', () => {
  it.each([
    ['en', en],
    ['de', de],
  ])('is one character in %s, never three dots', (_locale, source) => {
    expect(paths(strings(source).filter(([, text]) => text.includes('...')))).toEqual([])
  })

  it('stands apart from the word before it in German', () => {
    expect(paths(strings(de).filter(([, text]) => /\p{L}…/u.test(text)))).toEqual([])
  })
})
