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

function pairsOf(word: string): Map<string, number> {
  const pairs = new Map<string, number>()
  for (let at = 0; at < word.length - 1; at += 1) {
    const pair = word.slice(at, at + 2)
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
  }
  return pairs
}

/** The share of letter pairs two words have in common, 0 to 1; a word that begins the other counts as an abbreviation of it. */
function likeness(one: string, other: string): number {
  if (one === other) return 1
  const [short, long] = one.length < other.length ? [one, other] : [other, one]
  if (short.length > LETTERS_OF_A_WORD && long.startsWith(short)) return 0.9
  const [left, right] = [pairsOf(one), pairsOf(other)]
  let shared = 0
  for (const [pair, count] of left) shared += Math.min(count, right.get(pair) ?? 0)
  const alike = (2 * shared) / (one.length + other.length - 2)
  return alike >= 0.7 ? alike : 0
}

function covered(words: readonly string[], by: readonly string[]): number {
  const letters = words.reduce((sum, word) => sum + word.length, 0)
  if (letters === 0) return 0
  return words.reduce((sum, word) => sum + word.length * Math.max(0, ...by.map((other) => likeness(word, other))), 0) / letters
}

const NUMBER_WEIGHT = 0.75
const OTHER_NUMBER = 0.3

function scoreOf(folder: string, project: string): number {
  const [folderWords, projectWords] = [wordsOf(folder), wordsOf(project)]
  const name = 0.7 * covered(projectWords, folderWords) + 0.3 * covered(folderWords, projectWords)
  const [folderNumbers, projectNumbers] = [numbersOf(folder), numbersOf(project)]
  if (folderNumbers.some((number) => projectNumbers.includes(number))) return NUMBER_WEIGHT + (1 - NUMBER_WEIGHT) * name
  return folderNumbers.length > 0 && projectNumbers.length > 0 ? name * OTHER_NUMBER : name
}

/** The projects a folder probably belongs to, by the number and the words in its name, the likeliest first. */
export function likelyProjects(folder: string, projects: readonly NamedProject[]): LikelyProject[] {
  return projects
    .map(({ id, name }) => ({ projectId: id, projectName: name, score: Math.round(scoreOf(folder, name) * 100) / 100 }))
    .filter(({ score }) => score >= LEAST_SCORE)
    .toSorted((one, other) => other.score - one.score || one.projectName.localeCompare(other.projectName))
    .slice(0, NAMED_AT_MOST)
}
