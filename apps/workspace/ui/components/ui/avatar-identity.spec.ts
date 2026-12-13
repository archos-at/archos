// @disk-inputs: ui/styles/tokens.css
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { describe, expect, test } from 'vitest'

import { PERSON_INK_HUES } from '@/lib/person-inks/wire'
import { avatarColorStyle, avatarHue, identityInk, paperInk, personInitials } from './avatar-identity'

type Oklch = [number, number, number]

const parseOklch = (value: string): Oklch => {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/.exec(value)
  if (!match) throw new Error(`not an oklch colour: ${value}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

const oklab = ([L, C, h]: Oklch): [number, number, number] => [
  L,
  C * Math.cos((h * Math.PI) / 180),
  C * Math.sin((h * Math.PI) / 180),
]

type Linear = [number, number, number]

const clip = (value: number): number => Math.min(1, Math.max(0, value))

function linearOf(colour: Oklch): Linear {
  const [L, a, b] = oklab(colour)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

function luminanceOf(colour: Oklch): number {
  const [r, g, b] = linearOf(colour)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function oklabOfLinear([r, g, b]: Linear): Linear {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

type Vision = readonly [Linear, Linear, Linear]

/** Machado, Oliveira and Fernandes (2009), full severity, applied to linear sRGB. */
const COLOUR_BLIND: Record<'protan' | 'deutan' | 'tritan', Vision> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
}

const seenWith = (vision: Vision, colour: string): Linear => {
  const linear = linearOf(parseOklch(colour))
  const [r, g, b] = vision.map(([x, y, z]) => clip(x * linear[0] + y * linear[1] + z * linear[2]))
  return oklabOfLinear([r!, g!, b!])
}

function luminanceOfHex(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
  const linear = [r, g, b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

const luminance = (colour: string): number => (colour.startsWith('#') ? luminanceOfHex(colour) : luminanceOf(parseOklch(colour)))

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const TOKENS = postcss.parse(readFileSync(fileURLToPath(new URL('../../styles/tokens.css', import.meta.url)), 'utf8'))

function declared(selector: ':root' | '.dark'): Map<string, string> {
  const values = new Map<string, string>()
  TOKENS.walkRules((rule) => {
    if (rule.parent?.type !== 'root' || !rule.selectors.includes(selector)) return
    rule.walkDecls((declaration) => {
      values.set(declaration.prop, declaration.value)
    })
  })
  return values
}

const LIGHT = declared(':root')
const DARK = new Map([...LIGHT, ...declared('.dark')])

function token(theme: Map<string, string>, name: string): string {
  const value = theme.get(name)
  if (!value) throw new Error(`no ${name} in tokens.css`)
  const reference = /^var\((--[a-z0-9-]+)\)$/.exec(value)?.[1]
  return reference ? token(theme, reference) : value.replace(/\s*\/\*.*$/, '')
}

const INKS = PERSON_INK_HUES.map((_, ink) => ink)
const PLANES = ['--paper', '--desk', '--selected', '--sheet', '--pressed']
const PAGE = '#ffffff'
const VERDICTS = ['--signal-error', '--source-office-text', '--source-project-text']

const distance = (a: string, b: string): number => {
  const [x, y] = [oklab(parseOklch(a)), oklab(parseOklch(b))]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

const seenApart = (vision: Vision, a: string, b: string): number => {
  const [x, y] = [seenWith(vision, a), seenWith(vision, b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/** The indigo and the wine that replaced the orange and the green (ADR-0218). */
const AMENDED = [2, 4]

describe('the eight inks (tokens.css)', () => {
  test('are the frame’s hues, in the order an office hands them out, in every family and theme', () => {
    for (const ink of INKS) {
      for (const [theme, name] of [
        [LIGHT, `--person-paper-ink-${ink}`],
        [LIGHT, `--person-ink-${ink}`],
        [DARK, `--person-ink-${ink}`],
        [LIGHT, `--person-tint-${ink}`],
      ] as const) {
        expect(parseOklch(token(theme, name))[2], name).toBe(PERSON_INK_HUES[ink])
      }
    }
  })

  test('on a document’s page carry white words at 4.5:1 and stand 3:1 off the white page, in both themes', () => {
    for (const ink of INKS) {
      const onPage = token(LIGHT, `--person-paper-ink-${ink}`)
      expect(token(DARK, `--person-paper-ink-${ink}`)).toBe(onPage)
      expect(contrast('oklch(1 0 0)', onPage), `ink ${ink}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(onPage, PAGE), `ink ${ink}`).toBeGreaterThanOrEqual(3)
    }
    expect(contrast('oklch(1 0 0)', token(LIGHT, '--person-paper-ink-none'))).toBeGreaterThanOrEqual(4.5)
  })

  test('as a pill under the theme’s own words (`text-background`), carry dark mode’s near-black words at 4.5:1', () => {
    const words = token(DARK, '--background')
    for (const ink of INKS) {
      expect(contrast(words, token(DARK, `--person-ink-${ink}`)), `ink ${ink}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('as a ring or chip on the app’s planes, stand 3:1 off every plane in both themes (WCAG 1.4.11)', () => {
    for (const [name, theme] of [
      ['light', LIGHT],
      ['dark', DARK],
    ] as const) {
      for (const plane of PLANES) {
        for (const ink of INKS) {
          expect(contrast(token(theme, `--person-ink-${ink}`), token(theme, plane)), `${name}, ${plane}, ink ${ink}`).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })

  test('stay told apart from one another in both themes', () => {
    for (const theme of [LIGHT, DARK]) {
      for (const a of INKS) {
        for (const b of INKS.slice(a + 1)) {
          expect(distance(token(theme, `--person-ink-${a}`), token(theme, `--person-ink-${b}`)), `${a} and ${b}`).toBeGreaterThan(0.09)
        }
      }
    }
  })

  test('the indigo and the wine stay told apart from every other ink as protan, deutan and tritan eyes see them, in both themes', () => {
    for (const [name, theme] of [
      ['light', LIGHT],
      ['dark', DARK],
    ] as const) {
      for (const [vision, matrix] of Object.entries(COLOUR_BLIND)) {
        for (const a of AMENDED) {
          for (const b of INKS.filter((ink) => ink !== a)) {
            const apart = seenApart(matrix, token(theme, `--person-ink-${a}`), token(theme, `--person-ink-${b}`))
            expect(apart, `${name}, ${vision}, ${a} and ${b}`).toBeGreaterThanOrEqual(0.05)
          }
        }
      }
    }
  })

  test('sit clear of the verdict colours: ochre, red and green', () => {
    for (const verdict of VERDICTS) {
      const hue = parseOklch(token(LIGHT, verdict))[2]
      for (const ink of PERSON_INK_HUES) {
        const apart = Math.abs(((ink - hue + 540) % 360) - 180)
        expect(apart, `${ink} beside ${verdict}`).toBeGreaterThanOrEqual(35)
      }
    }
  })
})

describe('the red of a Brandschutz change on a document’s page (tokens.css)', () => {
  test('is the light theme’s error red in both themes, so its label’s white words and its count’s red digits on white hold 4.5:1 in dark too', () => {
    const red = token(DARK, '--paper-error')
    expect(red).toBe(token(LIGHT, '--paper-error'))
    expect(red).toBe(token(LIGHT, '--signal-error'))
    expect(contrast('oklch(1 0 0)', red)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('a person’s colour, by their id', () => {
  test('names the person’s own variable, falling back to neutral until their ink arrives', () => {
    expect(identityInk('user_01Anna')).toBe('var(--ink-of-user_5f_01Anna, var(--person-ink-none))')
    expect(paperInk('user_01Anna')).toBe('var(--paper-ink-of-user_5f_01Anna, var(--person-paper-ink-none))')
    expect(avatarColorStyle('user_01Anna').backgroundColor).toContain('var(--tint-of-user_5f_01Anna, var(--person-tint-none))')
  })

  test('is the same for the same person and differs between people', () => {
    expect(identityInk(' u-anna ')).toBe(identityInk('u-anna'))
    expect(avatarColorStyle('u-anna')).toEqual(avatarColorStyle('u-anna'))
    expect(avatarColorStyle('u-anna')).not.toEqual(avatarColorStyle('u-markus'))
    expect(paperInk('a_b')).not.toBe(paperInk('a.b'))
  })

  test('mixes the avatar against theme tokens, so dark mode needs no second avatar palette, and hardcodes no colour', () => {
    const style = avatarColorStyle('u-anna')
    expect(style.backgroundColor).toContain('var(--card)')
    expect(style.color).toContain('var(--foreground)')
    expect(`${style.backgroundColor} ${style.color}`).not.toMatch(/#|rgb\(|oklch\(/)
  })

  test('has no hue on the server, which holds no office’s inks', () => {
    expect(avatarHue('u-anna')).toBeNull()
  })
})

describe('personInitials', () => {
  test('takes the first letter of the first two name parts', () => {
    expect(personInitials('Anna Weber')).toBe('AW')
    expect(personInitials('Maria Anna von Ebner')).toBe('MA')
  })

  test('handles a single name', () => {
    expect(personInitials('Paula')).toBe('P')
  })

  test('collapses extra whitespace', () => {
    expect(personInitials('  markus   hofer  ')).toBe('MH')
  })

  test('falls back to a placeholder rather than rendering an empty disc', () => {
    expect(personInitials('')).toBe('?')
    expect(personInitials('   ')).toBe('?')
  })

  test('keeps diacritics rather than stripping them (German is the primary locale)', () => {
    expect(personInitials('Örs Ćurić')).toBe('ÖĆ')
    expect(personInitials('änna weber')).toBe('ÄW')
  })
})
