const LEADING = /^[\s_-]*(\d+(?:[._\-/ ]\d+)*)(?!\p{L})/u
const ANYWHERE = /(?<![\p{L}\d])\d+(?:[._\-/ ]\d+)*/gu
const YEAR = /^(?:19|20)\d{2}$/
const DIGITS_THAT_TELL = 5
const LETTERS_OF_A_WORD = 4

export interface NamedProject {
  id: string
  name: string
}

const partsOf = (number: string): string[] => number.split(/\D+/).filter(Boolean)
const isWithin = (part: string, most: number): boolean => part.length <= 2 && Number(part) >= 1 && Number(part) <= most
const isYear = (part: string): boolean => YEAR.test(part) || part.length === 2

function isDate(parts: readonly string[]): boolean {
  if (parts.length === 1 && /^(?:\d{6}|\d{8})$/.test(parts[0])) {
    const [digits] = parts
    const year = digits.length - 4
    return isDate([digits.slice(0, year), digits.slice(year, year + 2), digits.slice(year + 2)]) || isDate([digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)])
  }
  const [first, second, third] = parts
  if (second === undefined || !isWithin(second, 12)) return false
  if (third === undefined) return YEAR.test(first)
  return (isYear(first) && isWithin(third, 31)) || (isWithin(first, 31) && isYear(third))
}

const tells = (parts: readonly string[]): boolean => parts.join('').length >= DIGITS_THAT_TELL && !isDate(parts)

const spelledAlike = ([first, ...rest]: readonly string[]): string => [YEAR.test(first) && rest.length > 0 ? first.slice(2) : first, ...rest].join('')

const wordsOf = (text: string): string[] => (text.normalize('NFC').toLowerCase().match(/\p{L}+/gu) ?? []).filter((word) => word.length >= LETTERS_OF_A_WORD)

const numbersIn = (text: string): string[][] => (text.match(ANYWHERE) ?? []).map(partsOf).filter(tells)

/** Also with what follows it: `2024_017_101 EG` is sheet 101 of the project `2024_017`. */
const beginnings = (parts: readonly string[]): string[][] => parts.map((_, at) => parts.slice(0, at + 1)).filter(tells)

const isNumbered = (name: string, number: string): boolean => numbersIn(name).some((parts) => spelledAlike(parts) === number)

/** The leading numbers of the steps of a path, `2024_017 Lindengasse/Pläne/EG.pdf`, that could be a project's. */
export function leadingNumbers(steps: readonly string[]): string[][] {
  return steps.flatMap((step) => {
    const parts = partsOf(LEADING.exec(step)?.[1] ?? '')
    return parts.length > 0 && tells(parts) ? [parts] : []
  })
}

/** The one other project whose number a step of the path begins with. A number without a year, like a postal code, needs a word of the project's name beside it. */
export function otherProjectNamed(steps: readonly string[], current: NamedProject, projects: readonly NamedProject[]): NamedProject | null {
  const numbers = leadingNumbers(steps).flatMap((parts) => beginnings(parts).map((beginning) => ({ number: spelledAlike(beginning), alone: beginning.length === 1 })))
  if (numbers.length === 0) return null
  const own = wordsOf(current.name)
  const said = wordsOf(steps.join(' ')).filter((word) => !own.includes(word))
  const meant = projects.filter(({ name }) => numbers.some(({ number, alone }) => isNumbered(name, number) && (!alone || wordsOf(name).some((word) => said.includes(word)))))
  const everywhere = steps.flatMap((step) => numbersIn(step).flatMap(beginnings)).map(spelledAlike)
  if (everywhere.some((number) => isNumbered(current.name, number))) return null
  return meant.length === 1 && meant[0].id !== current.id ? meant[0] : null
}
