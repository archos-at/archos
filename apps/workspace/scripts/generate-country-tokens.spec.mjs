// @vitest-environment node
// @disk-inputs: ../../ci/country_tokens.json, bff/skills/country-tokens.generated.ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { jsPattern, outPath, renderCountryTokensModule, tokensPath } from './generate-country-tokens.mjs'

describe('the country tokens the skill validator reads', () => {
  it('are exactly what the generator emits for ci/country_tokens.json', () => {
    expect(
      readFileSync(outPath, 'utf-8'),
      'apps/workspace/bff/skills/country-tokens.generated.ts no longer matches ci/country_tokens.json. Run `task generate` and commit what it rewrites.',
    ).toBe(renderCountryTokensModule(JSON.parse(readFileSync(tokensPath, 'utf-8'))))
  })

  it('turns a leading (?i) into the i flag and refuses a Python construct JavaScript reads otherwise', () => {
    expect(jsPattern('(?i)oib-rl')).toEqual({ source: 'oib-rl', flags: 'i' })
    expect(jsPattern('\\bAT-[1-9]\\b')).toEqual({ source: '\\bAT-[1-9]\\b', flags: '' })
    expect(() => jsPattern('(?P<n>x)')).toThrow('JavaScript cannot read')
  })
})
