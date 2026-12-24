// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import postcss, { type Declaration } from 'postcss'
import { describe, expect, it } from 'vitest'
import { srcEntries, srcPath } from '@/test-utils/source-tree'

const ROOT = process.cwd()
const TOKENS = ['ui/styles/tokens.css', 'shared/brand/tokens.vars.css']

const MOTION_PROPERTY = /^(?:transition|animation)(?:-|$)|^--(?:default-)?(?:animate|transition)/
/** `0s` and the `0.01ms` that stills everything under reduced motion are no speeds. */
const WRITTEN_TIME = /(?:^|[\s,(])(?!0m?s\b|0\.01ms\b)\d*\.?\d+m?s\b/
const WRITTEN_CURVE = /cubic-bezier\(|(?:^|[\s,])ease(?:-in|-in-out|-out)?(?=[\s,]|$)/

const styleSheets = (): string[] =>
  srcEntries()
    .filter((key) => key.endsWith('.css'))
    .map((key) => relative(ROOT, srcPath(key, ROOT)).replace(/\\/g, '/'))
    .filter((path) => /^(?:app|ui|shared)\//.test(path) && !TOKENS.includes(path))

const offClock = ({ prop, value }: Pick<Declaration, 'prop' | 'value'>): boolean =>
  MOTION_PROPERTY.test(prop) && (WRITTEN_TIME.test(value) || WRITTEN_CURVE.test(value))

describe('the motion clock', () => {
  it('knows a timing written out from one that names its token', () => {
    expect(offClock({ prop: 'transition', value: 'opacity 150ms var(--ease-out)' })).toBe(true)
    expect(offClock({ prop: 'animation', value: 'pulse 1.1s infinite' })).toBe(true)
    expect(offClock({ prop: 'transition', value: 'opacity var(--motion-quick) ease' })).toBe(true)
    expect(offClock({ prop: 'animation-timing-function', value: 'cubic-bezier(0.16, 1, 0.3, 1)' })).toBe(true)
    expect(offClock({ prop: 'transition', value: 'overflow-y 0s var(--motion-base) allow-discrete' })).toBe(false)
    expect(offClock({ prop: 'transition-duration', value: '0.01ms' })).toBe(false)
    expect(offClock({ prop: 'transition-duration', value: '0.01s' })).toBe(true)
    expect(offClock({ prop: 'animation', value: 'pulse var(--motion-ambient) var(--ease-cycle) infinite' })).toBe(false)
  })

  it('is read from the tokens by every stylesheet', () => {
    const sheets = styleSheets()
    expect(sheets).toContain('app/globals.css')
    const written: string[] = []
    for (const path of sheets) {
      postcss.parse(readFileSync(path, 'utf8'), { from: path }).walkDecls((declaration) => {
        if (offClock(declaration)) written.push(`${path}:${declaration.source?.start?.line} ${declaration.prop}: ${declaration.value}`)
      })
    }
    expect(written).toEqual([])
  })
})
