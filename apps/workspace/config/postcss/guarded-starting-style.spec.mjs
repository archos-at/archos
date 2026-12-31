// @vitest-environment node
import { createRequire } from 'node:module'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const guard = require('./guarded-starting-style.cjs')
const config = require('../../postcss.config.js')

const unguarded = (css) => {
  const found = []
  postcss.parse(css).walkAtRules('starting-style', (rule) => {
    for (let p = rule.parent; p; p = p.parent) if (p.type === 'atrule' && p.name === 'supports') return
    found.push(rule.toString())
  })
  return found
}

describe('guarded-starting-style', () => {
  it('puts the rule into @supports wherever it stands', () => {
    const { css } = postcss([guard]).process('@layer a { .x { @starting-style { opacity: 0 } } } @starting-style { .y { opacity: 0 } }', { from: undefined })
    expect(css.match(/@supports \(opacity: 0\)/g)).toHaveLength(2)
    expect(css.match(/@starting-style/g)).toHaveLength(2)
    expect(unguarded(css)).toEqual([])
  })

  it('leaves one that is guarded already as it is', () => {
    const css = '@supports (opacity: 0) { @starting-style { .y { opacity: 0 } } }'
    expect(postcss([guard]).process(css, { from: undefined }).css).toBe(css)
  })

  it("guards Tailwind's starting: classes, nested or flattened", () => {
    const nested = '@layer utilities { .starting\\:opacity-0 { @starting-style { opacity: 0 } } }'
    const flat = '@layer utilities { @starting-style { .starting\\:opacity-0 { opacity: 0 } } }'
    for (const css of [nested, flat]) {
      const guarded = postcss([guard]).process(css, { from: undefined }).css
      expect(guarded).toContain('@starting-style')
      expect(unguarded(guarded)).toEqual([])
    }
  })

  it('is part of the build of the workspace', () => {
    expect(Object.keys(config.plugins).at(-1)).toMatch(/guarded-starting-style\.cjs$/)
  })
})
