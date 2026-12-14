/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { BadRequestError } from '@/lib/api/errors'
import {
  MEMORY_TOPIC_MAX_LENGTH,
  distinctTopicNames,
  normalizeTopic,
  requireRenameFrom,
  resolveTopic,
  summarizeTopics,
} from './topic'

describe('normalizeTopic', () => {
  it('trims the text and collapses every run of whitespace to one space', () => {
    expect(normalizeTopic('  Brand  schutz\t\nAnlage  ')).toBe('Brand schutz Anlage')
  })

  it('reads an empty, blank or absent topic as no topic', () => {
    expect(normalizeTopic('')).toBeNull()
    expect(normalizeTopic('   \n ')).toBeNull()
    expect(normalizeTopic(null)).toBeNull()
    expect(normalizeTopic(undefined)).toBeNull()
  })

  it('keeps the case the person typed: folding is for matching, not for storing', () => {
    expect(normalizeTopic('Bauherr')).toBe('Bauherr')
  })

  it('accepts a topic of exactly the maximum length, counted in characters', () => {
    const forty = 'ä'.repeat(MEMORY_TOPIC_MAX_LENGTH)
    expect(normalizeTopic(forty)).toBe(forty)
  })

  it('refuses a topic longer than the maximum, once its spaces are collapsed', () => {
    expect(() => normalizeTopic('x'.repeat(MEMORY_TOPIC_MAX_LENGTH + 1))).toThrow(BadRequestError)
    expect(normalizeTopic(`${'a'.repeat(30)}${' '.repeat(20)}${'b'.repeat(9)}`)).toBe(`${'a'.repeat(30)} ${'b'.repeat(9)}`)
  })

  it('refuses a value that is not text', () => {
    expect(() => normalizeTopic(42)).toThrow(BadRequestError)
    expect(() => normalizeTopic({ topic: 'Brandschutz' })).toThrow(BadRequestError)
  })
})

describe('resolveTopic', () => {
  const shelf = ['Brandschutz', 'Stellplätze', 'Bauherr']

  it('reuses the spelling the shelf already has, whatever the case', () => {
    expect(resolveTopic('brandschutz', shelf)).toBe('Brandschutz')
    expect(resolveTopic('  STELLPLÄTZE ', shelf)).toBe('Stellplätze')
  })

  it('folds with the German rules: Ä and ä are one letter', () => {
    expect(resolveTopic('stellplätze', ['Stellplätze'])).toBe('Stellplätze')
    expect(resolveTopic('ÄUßERES', ['äußeres'])).toBe('äußeres')
  })

  it('prefers the exact spelling when two spellings of one topic are on the shelf', () => {
    expect(resolveTopic('brandschutz', ['Brandschutz', 'brandschutz'])).toBe('brandschutz')
  })

  it('stores a new topic in its normalized spelling when the shelf has none like it', () => {
    expect(resolveTopic('  Fluchtwege  ', shelf)).toBe('Fluchtwege')
  })

  it('answers null for no topic, whatever the shelf holds', () => {
    expect(resolveTopic(null, shelf)).toBeNull()
    expect(resolveTopic('   ', shelf)).toBeNull()
  })
})

describe('summarizeTopics', () => {
  it('counts each topic on the notes that have one, most notes first, then by name', () => {
    const summary = summarizeTopics([
      { topic: 'Stellplätze' },
      { topic: 'Brandschutz' },
      { topic: null },
      { topic: 'Brandschutz' },
      { topic: 'Bauherr' },
      { topic: 'Stellplätze' },
      { topic: 'Brandschutz' },
    ])
    expect(summary).toEqual([
      { name: 'Brandschutz', count: 3 },
      { name: 'Stellplätze', count: 2 },
      { name: 'Bauherr', count: 1 },
    ])
  })
})

describe('distinctTopicNames', () => {
  it('names each topic once and leaves out the notes with no topic', () => {
    expect(
      distinctTopicNames([{ topic: 'Brandschutz' }, { topic: null }, { topic: 'Brandschutz' }, { topic: 'Zufahrt' }])
    ).toEqual(['Brandschutz', 'Zufahrt'])
  })
})

describe('requireRenameFrom', () => {
  it('passes a topic’s name and null for the notes with no topic', () => {
    expect(() => requireRenameFrom('Brandschutz')).not.toThrow()
    expect(() => requireRenameFrom(null)).not.toThrow()
  })

  it('refuses a blank from (400), which normalizes to no topic', () => {
    expect(() => requireRenameFrom('')).toThrow(BadRequestError)
    expect(() => requireRenameFrom('   ')).toThrow(BadRequestError)
  })
})
