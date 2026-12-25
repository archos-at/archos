import { createRequire } from 'node:module'
import { version as stylesheetVersion } from 'katex'
import { describe, expect, it } from 'vitest'

const here = createRequire(import.meta.url)

describe('formulas', () => {
  it('are drawn by the KaTeX whose stylesheet app/globals.css loads: another version renames classes, and subscripts lose their size', () => {
    const drawing = createRequire(here.resolve('rehype-katex'))('katex') as { version: string }
    expect(stylesheetVersion).toBe(drawing.version)
  })
})
