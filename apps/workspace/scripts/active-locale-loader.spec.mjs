import { describe, expect, it } from 'vitest'
import activeLocaleLoader from './active-locale-loader.cjs'

const inBrowser = (source) => activeLocaleLoader.call({ resourcePath: 'the namespace' }, source)

const CHAT = `import { chat as en } from '../dictionaries/en/chat'
import { chat as de } from '../dictionaries/de/chat'
import { defineNamespace } from '../namespace'

export const chatCopy = defineNamespace('chat', { en, de })
`

describe('a namespace as the browser gets it', () => {
  it('loads each language by itself, neither up front', () => {
    expect(inBrowser(CHAT)).toBe(`import { defineLoadedNamespace } from '../loaded-namespace'

export const chatCopy = await defineLoadedNamespace('chat', {
  en: () => import('../dictionaries/en/chat').then((module) => module.chat),
  de: () => import('../dictionaries/de/chat').then((module) => module.chat),
})
`)
  })

  it('is refused in another shape instead of shipping both languages', () => {
    expect(() => inBrowser("import { chat } from '../dictionaries/en/chat'\nexport const chatCopy = chat\n")).toThrow('the namespace')
  })
})
