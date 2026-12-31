/**
 * @vitest-environment node
 */
import { createRequire } from 'node:module'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

import postcssConfig from '../../postcss.config.js'
import squircleCorners from './squircle-corners.cjs'

const require = createRequire(import.meta.url)
const run = async (css) => (await postcss([squircleCorners()]).process(css, { from: undefined })).css
const declarationsOf = async (css) => (await run(css)).replace(/\s+/g, ' ').trim()

describe('squircle-corners', () => {
  it('scales a radius and gives its corner the brand shape', async () => {
    expect(await declarationsOf('.a { border-radius: 8px }')).toBe(
      '.a { border-radius: calc(8px * var(--ds-radius-scale, 1)); corner-shape: var(--ds-corner-shape, round) }',
    )
  })

  it('shapes only the corners a longhand rounds, logical ones too', async () => {
    expect(await declarationsOf('.a { border-top-left-radius: 3px; border-start-end-radius: 4px }')).toBe(
      '.a { border-top-left-radius: calc(3px * var(--ds-radius-scale, 1)); corner-top-left-shape: var(--ds-corner-shape, round); border-start-end-radius: calc(4px * var(--ds-radius-scale, 1)); corner-start-end-shape: var(--ds-corner-shape, round) }',
    )
  })

  it('scales each corner of a shorthand and leaves a square corner square', async () => {
    expect(await declarationsOf('.a { border-radius: 4px 4px 0 0 }')).toContain(
      'border-radius: calc(4px * var(--ds-radius-scale, 1)) calc(4px * var(--ds-radius-scale, 1)) 0 0;',
    )
  })

  it('scales a computed radius as a whole', async () => {
    expect(await declarationsOf('.a { border-radius: calc(var(--radius-control) + var(--out)) }')).toContain(
      'border-radius: calc(calc(var(--radius-control) + var(--out)) * var(--ds-radius-scale, 1));',
    )
  })

  it.each(['calc(infinity * 1px)', '9999px', '3.40282e38px', '50%'])('keeps a full radius (%s) unscaled and round', async (full) => {
    expect(await declarationsOf(`.a { border-radius: ${full} }`)).toBe(`.a { border-radius: ${full}; corner-shape: round }`)
  })

  it('lets an inherited radius inherit its shape too', async () => {
    expect(await declarationsOf('.a { border-radius: inherit }')).toBe('.a { border-radius: inherit; corner-shape: inherit }')
  })

  it('leaves a square corner alone', async () => {
    expect(await declarationsOf('.a { border-radius: 0 }')).toBe('.a { border-radius: 0 }')
  })

  it('keeps a shape written by hand', async () => {
    expect(await declarationsOf('.a { border-radius: 8px; corner-shape: bevel }')).toBe(
      '.a { border-radius: calc(8px * var(--ds-radius-scale, 1)); corner-shape: bevel }',
    )
  })

  it('scales a radius in a keyframe without adding a shape there', async () => {
    expect(await declarationsOf('@keyframes k { to { border-radius: 8px } }')).toBe(
      '@keyframes k { to { border-radius: calc(8px * var(--ds-radius-scale, 1)) } }',
    )
  })

  it('scales once when it runs twice', async () => {
    const once = await run('.a { border-radius: 8px }')
    expect(await run(once)).toBe(once)
  })
})

describe('postcss.config.js', () => {
  it('runs it right after Tailwind, so it sees every radius Tailwind writes', () => {
    expect(Object.keys(postcssConfig.plugins).slice(0, 2)).toEqual(['@tailwindcss/postcss', require.resolve('./squircle-corners.cjs')])
  })
})
