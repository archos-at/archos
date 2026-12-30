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

/** The share of the words, by their letters, that stand in the other name too. */
function covered(words: readonly string[], by: readonly string[]): number {
  const lettersOf = (some: readonly string[]): number => some.reduce((sum, word) => sum + word.length, 0)
  return words.length === 0 ? 0 : lettersOf(words.filter((word) => by.includes(word))) / lettersOf(words)
}

const PROJECT_NUMBER = /^\s*\d+(?:[._\-/ ]\d+)*(?=[\s._-]|$)/

/** Every word and every figure of a name, without the number an office puts in front of it. */
function spelledOut(name: string): string {
  const [number = ''] = PROJECT_NUMBER.exec(name) ?? []
  const own = numbersOf(number).length > 0 ? name.slice(number.length) : name
  return (plain(own).match(/\p{L}+|\d+/gu) ?? []).toSorted().join(' ')
}

const isSameName = (folder: string, project: string): boolean => spelledOut(folder) !== '' && spelledOut(folder) === spelledOut(project)

const NUMBER_WEIGHT = 0.75

function likenessOf(folder: string, above: readonly string[], project: string): Pick<LikelyProject, 'score' | 'because' | 'sure'> {
  const [folderWords, projectWords] = [wordsOf(folder), wordsOf(project)]
  const name = 0.7 * covered(projectWords, folderWords) + 0.3 * covered(folderWords, projectWords)
  const [folderNumbers, projectNumbers] = [[...numbersOf(folder), ...numbersWithYear(folder, above)], numbersOf(project)]
  if (folderNumbers.some((number) => projectNumbers.includes(number))) return { score: NUMBER_WEIGHT + (1 - NUMBER_WEIGHT) * name, because: 'number', sure: name > 0 || folderWords.length === 0 || projectWords.length === 0 }
  return { score: folderNumbers.length > 0 && projectNumbers.length > 0 ? 0 : name, because: 'name', sure: isSameName(folder, project) }
}

/** The projects a folder probably belongs to, by the number and the words in its name, the likeliest first. `above` are the folders it lies in. */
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
