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

/** Markdown, diagram, shell and compose file source, where a straight quote is syntax. */
const SOURCE_TEXT = /^(pages\.(starters|templates)\.|fileServer\.connect\.(nasNotes|invited\.log)\.)/

const offenders = (source: unknown, wrong: RegExp): string[] =>
  strings(source)
    .filter(([path, text]) => !SOURCE_TEXT.test(path) && wrong.test(text))
    .map(([path]) => path)

describe('quotation marks', () => {
  it('are never straight', () => {
    expect([...offenders(en, /"/), ...offenders(de, /"/)]).toEqual([])
  })

  it('open low and close high in German', () => {
    expect(offenders(de, /„[^“]*(”|$)|«|»/)).toEqual([])
  })

  it('are not German in English', () => {
    expect(offenders(en, /„/)).toEqual([])
  })
})
