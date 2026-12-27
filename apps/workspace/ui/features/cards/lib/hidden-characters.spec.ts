// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { holdsHidden, piecesOf } from './hidden-characters'

const spelled = (text: string): string => piecesOf(text).map((piece) => (piece.hidden ? `<${piece.text}>` : piece.text)).join('')

describe('characters nobody can see', () => {
  it.each([
    ['a right-to-left override', 'anna\u202E@evil.example', 'anna<U+202E>@evil.example'],
    ['isolates', '\u2066a\u2067b\u2068c\u2069', '<U+2066>a<U+2067>b<U+2068>c<U+2069>'],
    ['zero-width characters', 'a\u200Bb\u200Cc\u200Dd\uFEFFe\u2060f', 'a<U+200B>b<U+200C>c<U+200D>d<U+FEFF>e<U+2060>f'],
    ['tag characters', 'ok\u{E0049}\u{E0067}', 'ok<U+E0049 U+E0067>'],
    ['control characters', 'a\u0000b\u0008c\u007Fd\u0085e', 'a<U+0000>b<U+0008>c<U+007F>d<U+0085>e'],
    ['a carriage return that would write over its line', 'pay 10\rpay 99', 'pay 10<U+000D>pay 99'],
    ['line and paragraph separators', 'a\u2028b\u2029c', 'a<U+2028>b<U+2029>c'],
    ['blank letters and selectors', 'a\u3164b\u{E0100}\uFE0F', 'a<U+3164>b<U+E0100 U+FE0F>'],
    ['a joiner beside an emoji that joins nothing', '👍\u200Dok', '👍<U+200D>ok'],
    ['what follows an emoji’s own selector', '❤\uFE0F\uFE01\uFE02', '❤\uFE0F<U+FE01 U+FE02>'],
    ['a hidden character before a line end', 'a\u200B\nb', 'a<U+200B>\nb'],
  ])('spells out %s', (_what, text, expected) => {
    expect(spelled(text)).toBe(expected)
    expect(holdsHidden(text)).toBe(true)
  })

  it.each([
    ['line ends and tabs', 'a\n\tb\r\nc'],
    ['emoji that a joiner holds together', '👩🏽‍💻 👨‍👩‍👧 🏳️‍🌈 ❤️‍🔥 1️⃣'],
    ['other writing directions', 'שלום مرحبا'],
    ['accents, dashes and spaces', 'Wärmedämmung – 24\u00A0cm, e\u0301'],
    ['an empty text', ''],
  ])('leaves %s alone', (_what, text) => {
    expect(spelled(text)).toBe(text)
    expect(holdsHidden(text)).toBe(false)
  })

  it('finds them in every value and every name, however deep', () => {
    expect(holdsHidden({ to: [{ address: 'a\u202Eb' }] })).toBe(true)
    expect(holdsHidden({ outer: { 'na\u200Bme': 1 } })).toBe(true)
    expect(holdsHidden({ to: ['a', 1, true, null], when: undefined })).toBe(false)
  })
})
