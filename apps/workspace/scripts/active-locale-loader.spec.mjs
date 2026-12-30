// @disk-inputs: i18n/namespaces/**
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const activeLocaleLoader = createRequire(import.meta.url)('./active-locale-loader.cjs')
const DIR = join(process.cwd(), 'i18n/namespaces')
const inBrowser = (file, source) => activeLocaleLoader.call({ resourcePath: file }, source)

describe('the namespaces as the browser gets them', () => {
  it.each(readdirSync(DIR))('%s imports neither language up front', (file) => {
    const code = inBrowser(file, readFileSync(join(DIR, file), 'utf8'))
    expect(code).not.toMatch(/^import .*dictionaries/m)
    expect(code).toMatch(/en: \(\) => import\('\.\.\/dictionaries\/en\/[\w-]+'\)/)
    expect(code).toMatch(/de: \(\) => import\('\.\.\/dictionaries\/de\/[\w-]+'\)/)
  })

  it('refuses a namespace of another shape instead of shipping both languages', () => {
    expect(() => inBrowser('odd.ts', "import { chat } from '../dictionaries/en/chat'\nexport const chatCopy = chat\n")).toThrow('odd.ts')
  })
})
