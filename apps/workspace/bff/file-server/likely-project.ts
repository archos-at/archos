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
const YEAR = /^(?:19|20)\d{2}$/
const UMLAUTS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }

const plain = (text: string): string =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => UMLAUTS[letter])
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
const wordsOf = (text: string): string[] => [...new Set((plain(text).match(/\p{L}+/gu) ?? []).filter((word) => word.length >= LETTERS_OF_A_WORD))]

/** Numbers as an office writes them, `2024_017` like `2024-017`. A year alone says too little. */
const numbersOf = (text: string): string[] => (text.match(NUMBER) ?? []).map((number) => number.replace(/\D/g, '')).filter((digits) => digits.length >= DIGITS_THAT_TELL && !YEAR.test(digits))

/** The share of the words, by their letters, that stand in the other name too. */
function covered(words: readonly string[], by: readonly string[]): number {
  const lettersOf = (some: readonly string[]): number => some.reduce((sum, word) => sum + word.length, 0)
  return words.length === 0 ? 0 : lettersOf(words.filter((word) => by.includes(word))) / lettersOf(words)
}

const NUMBER_WEIGHT = 0.75

function scoreOf(folder: string, project: string): number {
  const [folderWords, projectWords] = [wordsOf(folder), wordsOf(project)]
  const name = 0.7 * covered(projectWords, folderWords) + 0.3 * covered(folderWords, projectWords)
  const [folderNumbers, projectNumbers] = [numbersOf(folder), numbersOf(project)]
  if (folderNumbers.some((number) => projectNumbers.includes(number))) return NUMBER_WEIGHT + (1 - NUMBER_WEIGHT) * name
  return folderNumbers.length > 0 && projectNumbers.length > 0 ? 0 : name
}

/** The projects a folder probably belongs to, by the number and the words in its name, the likeliest first. */
export function likelyProjects(folder: string, projects: readonly NamedProject[]): LikelyProject[] {
  return projects
    .map(({ id, name }) => ({ projectId: id, projectName: name, score: Math.round(scoreOf(folder, name) * 100) / 100 }))
    .filter(({ score }) => score >= LEAST_SCORE)
    .toSorted((one, other) => other.score - one.score || one.projectName.localeCompare(other.projectName))
    .slice(0, NAMED_AT_MOST)
}
