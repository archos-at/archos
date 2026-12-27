import { codePointAt, codePointBefore, isAsciiLetter } from './code-points'
import { BREAK_HYPHENS } from './hyphenation'
import { digitAt, digitTouches, type Digit, isWhitespace, skipSeparator } from './screen-chars'

const MASK = '••••'
const MARKS = '-.'
const LETTER = /\p{L}/u
const DIGIT = /^[0-9]$/
const CAPITAL = /^[A-Z]$/

// prettier-ignore
export const IBAN_REGISTRY: ReadonlyMap<string, string> = new Map(
  Object.entries({
    AD: '4!n4!n12!c', AE: '3!n16!n', AL: '8!n16!c', AO: '21!n', AT: '5!n11!n', AX: '3!n11!n',
    AZ: '4!a20!c', BA: '3!n3!n8!n2!n', BE: '3!n7!n2!n', BF: '2!c22!n', BG: '4!a4!n2!n8!c', BH: '4!a14!c',
    BI: '5!n5!n11!n2!n', BJ: '2!c22!n', BL: '5!n5!n11!c2!n', BR: '8!n5!n10!n1!a1!c', BY: '4!c4!n16!c', CF: '23!n',
    CG: '23!n', CH: '5!n12!c', CI: '2!c22!n', CM: '23!n', CR: '4!n14!n', CV: '21!n',
    CY: '3!n5!n16!c', CZ: '4!n16!n', DE: '8!n10!n', DJ: '5!n5!n11!n2!n', DK: '4!n9!n1!n', DO: '4!c20!n',
    DZ: '22!n', EE: '2!n14!n', EG: '4!n4!n17!n', ES: '4!n4!n1!n1!n10!n', FI: '3!n11!n', FK: '2!a12!n',
    FO: '4!n9!n1!n', FR: '5!n5!n11!c2!n', GA: '23!n', GB: '4!a6!n8!n', GE: '2!a16!n', GF: '5!n5!n11!c2!n',
    GG: '4!a6!n8!n', GI: '4!a15!c', GL: '4!n9!n1!n', GP: '5!n5!n11!c2!n', GQ: '23!n', GR: '3!n4!n16!c',
    GT: '4!c20!c', GW: '2!c19!n', HN: '4!a20!n', HR: '7!n10!n', HU: '3!n4!n1!n15!n1!n', IE: '4!a6!n8!n',
    IL: '3!n3!n13!n', IM: '4!a6!n8!n', IQ: '4!a3!n12!n', IR: '22!n', IS: '4!n2!n6!n10!n', IT: '1!a5!n5!n12!c',
    JE: '4!a6!n8!n', JO: '4!a4!n18!c', KM: '23!n', KW: '4!a22!c', KZ: '3!n13!c', LB: '4!n20!c',
    LC: '4!a24!c', LI: '5!n12!c', LT: '5!n11!n', LU: '3!n13!c', LV: '4!a13!c', LY: '3!n3!n15!n',
    MA: '24!n', MC: '5!n5!n11!c2!n', MD: '2!c18!c', ME: '3!n13!n2!n', MF: '5!n5!n11!c2!n', MG: '23!n',
    MK: '3!n10!c2!n', ML: '2!c22!n', MN: '4!n12!n', MQ: '5!n5!n11!c2!n', MR: '5!n5!n11!n2!n', MT: '4!a5!n18!c',
    MU: '4!a2!n2!n12!n3!n3!a', MZ: '21!n', NC: '5!n5!n11!c2!n', NE: '2!c22!n', NI: '4!a20!n', NL: '4!a10!n',
    NO: '4!n6!n1!n', OM: '3!n16!c', PF: '5!n5!n11!c2!n', PK: '4!a16!c', PL: '8!n16!n', PM: '5!n5!n11!c2!n',
    PS: '4!a21!c', PT: '4!n4!n11!n2!n', QA: '4!a21!c', RE: '5!n5!n11!c2!n', RO: '4!a16!c', RS: '3!n13!n2!n',
    RU: '9!n5!n15!c', SA: '2!n18!c', SC: '4!a2!n2!n16!n3!a', SD: '2!n12!n', SE: '3!n16!n1!n', SI: '5!n8!n2!n',
    SK: '4!n6!n10!n', SM: '1!a5!n5!n12!c', SN: '2!c22!n', SO: '4!n3!n12!n', ST: '4!n4!n11!n2!n', SV: '4!a20!n',
    TD: '23!n', TF: '5!n5!n11!c2!n', TG: '2!c22!n', TL: '3!n14!n2!n', TN: '2!n3!n13!n2!n', TR: '5!n1!n16!c',
    UA: '6!n19!c', VA: '3!n15!n', VG: '4!a16!n', WF: '5!n5!n11!c2!n', XK: '4!n10!n2!n', YE: '4!a4!n18!c',
    YT: '5!n5!n11!c2!n',
  })
)

const SHAPES: ReadonlyMap<string, string> = new Map(
  [...IBAN_REGISTRY].map(([country, bban]) => [
    country,
    'nn' +
      [...bban.matchAll(/(\d+)!([nac])/g)].map(([, count, kind]) => kind.repeat(Number(count))).join(''),
  ])
)

function fits(char: string, kind: string): boolean {
  if (kind === 'n') return DIGIT.test(char)
  if (kind === 'a') return CAPITAL.test(char)
  return DIGIT.test(char) || CAPITAL.test(char)
}

export function validIban(compact: string): boolean {
  const shape = SHAPES.get(compact.slice(0, 2))
  if (shape === undefined || compact.length !== shape.length + 2) return false
  if (![...shape].every((kind, at) => fits(compact[at + 2], kind))) return false
  let remainder = 0
  for (const char of compact.slice(4) + compact.slice(0, 4)) {
    for (const digit of String(parseInt(char, 36)))
      remainder = (remainder * 10 + Number(digit)) % 97
  }
  return remainder === 1
}

function ibanChar(text: string, index: number, kind: string): Digit | null {
  const letter = isAsciiLetter(text[index]) ? { value: text[index].toUpperCase(), width: 1 } : null
  const char = digitAt(text, index) ?? letter
  return char && fits(char.value, kind) ? char : null
}

type Joint = string | null

function joint(text: string, index: number, wraps: ReadonlySet<number>): [Joint, number] {
  if (wraps.has(index)) return [null, BREAK_HYPHENS.includes(text[index]) ? index + 1 : index]
  const after = skipSeparator(text, index, MARKS)
  if (after === index) return ['', index]
  return [isWhitespace(text[index]) ? ' ' : text[index], after]
}

function grouped(joints: ReadonlyMap<number, Joint>, width: number): boolean {
  const groups = new Set<Joint>()
  for (const [position, kind] of joints) if (position % width === 0 && kind !== null) groups.add(kind)
  if (groups.size === 0) return true
  const country = joints.get(2) ?? null
  return groups.size === 1 && (country === null || country === '' || groups.has(country))
}

function runsOn(text: string, end: number, soft: ReadonlySet<number>): boolean {
  const inAWord = LETTER.test(codePointBefore(text, end)) && LETTER.test(codePointAt(text, end))
  return inAWord || digitTouches(text, end, soft)
}

export interface IbanMatch {
  compact: string
  end: number
}

export function ibanAt(
  text: string,
  start: number,
  soft: ReadonlySet<number>,
  wraps: ReadonlySet<number>
): IbanMatch | null {
  return ibanInGroups(text, start, soft, wraps, 4) ?? ibanInGroups(text, start, soft, wraps, 2)
}

function ibanInGroups(
  text: string,
  start: number,
  soft: ReadonlySet<number>,
  wraps: ReadonlySet<number>,
  width: number
): IbanMatch | null {
  const country = text.slice(start, start + 2).toUpperCase()
  const shape = SHAPES.get(country)
  if (shape === undefined) return null
  const joints = new Map<number, Joint>()
  let compact = country
  let index = start + 2
  for (let position = 2; position < shape.length + 2; position += 1) {
    if (position === 2 || position % width === 0) {
      const [kind, after] = joint(text, index, wraps)
      joints.set(position, kind)
      index = after
    }
    const char = ibanChar(text, index, shape[position - 2])
    if (!char) return null
    compact += char.value
    index += char.width
  }
  if (!grouped(joints, width) || runsOn(text, index, soft) || !validIban(compact)) return null
  return { compact, end: index }
}

export function maskIban(compact: string): string {
  const hidden = Math.ceil(Math.max(compact.length - 8, 0) / 4)
  return [compact.slice(0, 4), ...Array<string>(hidden).fill(MASK), compact.slice(-4)].join(' ')
}
