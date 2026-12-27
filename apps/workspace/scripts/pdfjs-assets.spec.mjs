// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PDFJS_ASSETS } from './pdfjs-assets.mjs'

describe('the pdf.js assets staged in public/pdfjs', () => {
  it('include the wasm decoders the document parameters point pdf.js at', () => {
    expect(PDFJS_ASSETS).toContainEqual({ from: 'wasm', to: 'wasm' })
  })
})
