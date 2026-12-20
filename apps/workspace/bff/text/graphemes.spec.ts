/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { singleLine, stripFormatControls } from './graphemes'

describe('stripFormatControls', () => {
  it('removes bidi overrides and isolates, zero-width characters, the soft hyphen and the BOM', () => {
    expect(stripFormatControls('Rechnung\u202Efdp.exe')).toBe('Rechnungfdp.exe')
    expect(stripFormatControls('\u2066a\u2069\u200Bb\u200D\uFEFFc\u00ADd')).toBe('abcd')
  })
})

describe('singleLine', () => {
  it('turns CR, LF, NUL and C1 controls into one space each run, and trims', () => {
    expect(singleLine(' Plan\r\nBcc: x@y\u0000z\u0085w ')).toBe('Plan Bcc: x@y z w')
  })

  it('collapses the Unicode line and paragraph separators too', () => {
    expect(singleLine('a\u2028b\u2029c')).toBe('a b c')
  })

  it('drops format characters before collapsing, so an override cannot hide a gap', () => {
    expect(singleLine('a \u202E b')).toBe('a b')
  })
})
