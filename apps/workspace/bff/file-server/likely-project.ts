import type { LikelyProject } from './wire'

export interface NamedProject {
  id: string
  name: string
}

const NAMED_AT_MOST = 3
const LEAST_SCORE = 0.35
const LETTERS_OF_A_WORD = 3
const NUMBER = /\d+(?:[._\-/ ]\d+)*/g
const DIGITS_THAT_TELL = 3
export const YEAR = /^(?:19|20)\d{2}$/
const UMLAUTS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }

const plain = (text: string): string =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => UMLAUTS[letter])
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
const wordsOf = (text: string): string[] => [...new Set((plain(text).match(/\p{L}+/gu) ?? []).filter((word) => word.length >= LETTERS_OF_A_WORD))]

const digitsOf = (text: string): string[] => (text.match(NUMBER) ?? []).map((number) => number.replace(/\D/g, ''))

/** Numbers as an office writes them, `2024_017` like `2024-017`. A year alone says too little. */
export const numbersOf = (text: string): string[] => digitsOf(text).filter((digits) => digits.length >= DIGITS_THAT_TELL && !YEAR.test(digits))

/** `017` in the folder `2024` is what others write as `2024-017` or `24-017`. */
function numbersWithYear(name: string, above: readonly string[]): string[] {
  const year = above.findLast((step) => YEAR.test(step.trim()))?.trim()
  const [first] = digitsOf(name)
  if (year === undefined || first === undefined || first.length > DIGITS_THAT_TELL || !/^\s*\d/.test(name)) return []
  return [`${year}${first}`, `${year.slice(2)}${first}`].filter((digits) => digits.length > DIGITS_THAT_TELL)
}

/** `Dachausbau` for `Dachgeschoßausbau`: the long word without a part from its middle. */
function isShortFor(short: string, long: string): boolean {
  if (short.length >= long.length) return false
  const start = [...short].findIndex((letter, at) => letter !== long[at])
  const head = start === -1 ? short.length : start
  const tail = [...short].toReversed().findIndex((letter, at) => letter !== long[long.length - 1 - at])
  const shared = tail === -1 ? short.length : tail
  return head >= LETTERS_OF_A_WORD && shared >= LETTERS_OF_A_WORD && head + shared >= short.length
}

const SHORTENED = 0.4

/** A shortened word says less: Mühlgasse is not Mühlfeldgasse. */
const sameness = (one: string, other: string): number => (one === other ? 1 : isShortFor(one, other) || isShortFor(other, one) ? SHORTENED : 0)

function covered(words: readonly string[], by: readonly string[]): number {
  const letters = words.reduce((sum, word) => sum + word.length, 0)
  const found = words.reduce((sum, word) => sum + word.length * Math.max(0, ...by.map((other) => sameness(word, other))), 0)
  return letters === 0 ? 0 : found / letters
}

const HOUSE = /(\p{L}{3,})[\s_]+(\d{1,3}[a-z]?(?:\s?[-–/+]\s?\d{1,3}[a-z]?)*)(?![\p{L}\d])/gu

function housesOf(text: string): Map<string, string[]> {
  return new Map([...plain(text).matchAll(HOUSE)].map(([, street, numbers]) => [street, numbers.split(/[^a-z\d]+/)]))
}

/** Whether two names mean the same house, `Lindengasse 12`; null where they do not both name a number in one street. */
function isSameHouse(folder: string, project: string): boolean | null {
  const there = housesOf(project)
  const both = [...housesOf(folder)].flatMap(([street, numbers]) => (there.has(street) ? [numbers.some((number) => there.get(street)?.includes(number))] : []))
  return both.length === 0 ? null : both.some(Boolean)
}

const PROJECT_NUMBER = /^\s*\d+(?:[._\-/ ]\d+)*(?=[\s._-]|$)/

function spelledOut(name: string): string {
  const [number = ''] = PROJECT_NUMBER.exec(name) ?? []
  const own = numbersOf(number).length > 0 ? name.slice(number.length) : name
  return (plain(own).match(/\p{L}+|\d+/gu) ?? []).toSorted().join(' ')
}

const isSameName = (folder: string, project: string): boolean => spelledOut(folder) !== '' && spelledOut(folder) === spelledOut(project)

const NUMBER_WEIGHT = 0.75
const HOUSE_WEIGHT = 0.6

function likenessOf(folder: string, above: readonly string[], project: string): Pick<LikelyProject, 'score' | 'because' | 'sure'> {
  const [folderWords, projectWords] = [wordsOf(folder), wordsOf(project)]
  const name = 0.7 * covered(projectWords, folderWords) + 0.3 * covered(folderWords, projectWords)
  const [folderNumbers, projectNumbers] = [[...numbersOf(folder), ...numbersWithYear(folder, above)], numbersOf(project)]
  if (folderNumbers.some((number) => projectNumbers.includes(number))) return { score: NUMBER_WEIGHT + (1 - NUMBER_WEIGHT) * name, because: 'number', sure: folderWords.some((word) => projectWords.includes(word)) || folderWords.length === 0 || projectWords.length === 0 }
  const house = isSameHouse(folder, project)
  if ((folderNumbers.length > 0 && projectNumbers.length > 0) || house === false) return { score: 0, because: 'name', sure: false }
  return { score: house ? HOUSE_WEIGHT + (1 - HOUSE_WEIGHT) * name : name, because: 'name', sure: isSameName(folder, project) }
}

export function likelyProjects(folder: string, projects: readonly NamedProject[], above: readonly string[] = []): LikelyProject[] {
  return projects
    .map(({ id, name }) => {
      const { score, because, sure } = likenessOf(folder, above, name)
      return { projectId: id, projectName: name, score: Math.round(score * 100) / 100, because, sure }
    })
    .filter(({ score }) => score >= LEAST_SCORE)
    .toSorted((one, other) => other.score - one.score || one.projectName.localeCompare(other.projectName))
    .slice(0, NAMED_AT_MOST)
}
