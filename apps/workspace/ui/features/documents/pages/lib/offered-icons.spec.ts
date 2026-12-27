import { describe, expect, it } from 'vitest'
import { pages as inGerman } from '@/i18n/dictionaries/de/pages'
import { pages as inEnglish } from '@/i18n/dictionaries/en/pages'
import { isPageIcon } from '@/lib/pages/page-icon'
import { iconsFor, offeredIcons } from './offered-icons'

const german = offeredIcons(inGerman.icon.offered)
const names = (query: string): string[] => iconsFor(query, german).map(({ icon }) => icon)

describe('the icons a page can have', () => {
  it('are one emoji each, in the same order in both languages, and every one has words to find it by', () => {
    expect(german.filter(({ icon, words }) => !isPageIcon(icon) || words === '')).toEqual([])
    expect(new Set(german.map(({ icon }) => icon)).size).toBe(german.length)
    expect(offeredIcons(inEnglish.icon.offered).map(({ icon }) => icon)).toEqual(german.map(({ icon }) => icon))
  })

  it('are found by the start of a word, or nearly', () => {
    expect(names('kran')[0]).toBe('🏗️')
    expect(names('proto')[0]).toBe('📝')
    expect(names('dach')[0]).toBe('🏠')
    expect(names('brandschutz')).toEqual(expect.arrayContaining(['🔥', '🧯']))
    expect(names('xqzz')).toEqual([])
    expect(names('')).toHaveLength(german.length)
  })

  it('are any emoji somebody types or pastes', () => {
    expect(names('🦊')).toEqual(['🦊'])
  })
})
