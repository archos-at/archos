import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineLoadedNamespace, loadLocale } from './loaded-namespace'
import { translatorFor } from './namespace'

describe('a namespace in the browser', () => {
  beforeEach(() => {
    document.documentElement.lang = 'de'
  })

  it('loads the language of the page and no other', async () => {
    const en = vi.fn(async () => ({ greeting: 'Hello' }))
    const copy = await defineLoadedNamespace('greetings', { en, de: async () => ({ greeting: 'Guten Tag' }) })
    expect(translatorFor(copy, 'de')('greeting')).toBe('Guten Tag')
    expect(en).not.toHaveBeenCalled()
  })

  it('has the other language after a switch, for every namespace on the page', async () => {
    const first = await defineLoadedNamespace('first', { en: async () => ({ word: 'one' }), de: async () => ({ word: 'eins' }) })
    const second = await defineLoadedNamespace('second', { en: async () => ({ word: 'two' }), de: async () => ({ word: 'zwei' }) })
    await loadLocale('en')
    expect([translatorFor(first, 'en')('word'), translatorFor(second, 'en')('word')]).toEqual(['one', 'two'])
    expect(loadLocale('en')).toBeNull()
  })

  it('takes along a namespace that arrives while the switch is loading', async () => {
    let arrive = (_: { word: string }): void => {}
    await defineLoadedNamespace('slow', { en: () => new Promise<{ word: string }>((resolve) => (arrive = resolve)), de: async () => ({ word: 'langsam' }) })
    const switched = loadLocale('en')
    const late = await defineLoadedNamespace('late', { en: async () => ({ word: 'late' }), de: async () => ({ word: 'spät' }) })
    arrive({ word: 'slow' })
    await switched
    expect(translatorFor(late, 'en')('word')).toBe('late')
  })

  it('shows the language it has rather than none', async () => {
    const copy = await defineLoadedNamespace('only', { en: async () => ({ word: 'one' }), de: async () => ({ word: 'eins' }) })
    expect(translatorFor(copy, 'en')('word')).toBe('eins')
  })
})
