/** `from` is relative to the pdfjs-dist package root; `to` to `public/pdfjs/`. */
export const PDFJS_ASSETS = [
  { from: 'legacy/build/pdf.worker.min.mjs', to: 'pdf.worker.min.mjs' },
  { from: 'cmaps', to: 'cmaps' },
  { from: 'standard_fonts', to: 'standard_fonts' },
  { from: 'wasm', to: 'wasm' },
]
