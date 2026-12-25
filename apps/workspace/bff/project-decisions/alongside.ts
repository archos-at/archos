export interface Holding {
  readonly id: string
  readonly number: number
  readonly statement: string
  readonly folder: string | null
  readonly appliesTo: string | null
}

export type WaitingOne = Pick<Holding, 'id' | 'statement' | 'folder'> & { readonly appliesTo?: string | null; readonly replaces: readonly string[] }

export const MOST_ALONGSIDE = 3
const ALIKE_IN_ONE_FOLDER = 0.15
const ALIKE_ANYWHERE = 0.35
const ALIKE_THOUGH_THE_FOLDER_KNOWS = 0.6
const SAME_FOLDER_FIRST = 0.25
const ANOTHER_PART_LAST = 0.25
const PARTLY_THE_SAME_WORD = 0.8
const SMALL_WORD = 0.3

type Words = ReadonlyMap<string, number>

const plain = (word: string): string => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const wordsIn = (text: string): string[] => text.match(/\p{L}[\p{L}\p{M}]*/gu) ?? []

/** The letters by which a sentence names parts of a project: A and B in "Haus A und B". */
const partsIn = (text: string): ReadonlySet<string> => new Set(text.match(/(?<![\p{L}\p{N}])\p{Lu}(?![\p{L}\p{N}])/gu) ?? [])

/** Words such as "Haus" that mostly stand before the letter of a part say where, not what. */
function wordsForParts(texts: readonly string[]): ReadonlySet<string> {
  const seen = new Map<string, { all: number; beforeLetter: number }>()
  for (const text of texts) {
    const words = wordsIn(text)
    words.forEach((word, at) => {
      const count = seen.get(plain(word)) ?? { all: 0, beforeLetter: 0 }
      seen.set(plain(word), { all: count.all + 1, beforeLetter: count.beforeLetter + (/^\p{Lu}$/u.test(words[at + 1] ?? '') ? 1 : 0) })
    })
  }
  return new Set([...seen].filter(([, { all, beforeLetter }]) => beforeLetter * 2 > all).map(([word]) => word))
}

function weighed(text: string, forParts: ReadonlySet<string>): Words {
  const words = wordsIn(text)
  const namesThingsInCapitals = words.slice(1).some((word) => /^\p{Lu}\p{Ll}/u.test(word))
  const weights = new Map<string, number>()
  for (const word of words) {
    const small = /^\p{Ll}/u.test(word)
    if (word.length < (small ? 4 : 3) || forParts.has(plain(word))) continue
    weights.set(plain(word), small && namesThingsInCapitals ? SMALL_WORD : 1)
  }
  return weights
}

function sameWord(a: string, b: string): number {
  if (a === b) return 1
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  const begins = long.startsWith(short) && (short.length >= 4 || long.length - short.length <= 2)
  return begins || (short.length >= 5 && long.endsWith(short)) ? PARTLY_THE_SAME_WORD : 0
}

function alike(waiting: Words, holding: Words, worth: (word: string) => number): number {
  const total = (words: Words): number => [...words].reduce((sum, [word, weight]) => sum + weight * worth(word), 0)
  let shared = 0
  for (const [word, weight] of holding) {
    const most = Math.max(0, ...[...waiting].map(([other, otherWeight]) => sameWord(word, other) * Math.min(weight, otherWeight)))
    shared += most * worth(word)
  }
  const least = Math.min(total(waiting), total(holding))
  return least === 0 ? 0 : Math.min(1, shared / least)
}

const isDisjoint = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size > 0 && b.size > 0 && ![...a].some((one) => b.has(one))
const wholeText = ({ statement, appliesTo }: Pick<WaitingOne, 'statement' | 'appliesTo'>): string => `${statement} ${appliesTo ?? ''}`

export function holdingAlongside(waiting: readonly WaitingOne[], holding: readonly Holding[]): Map<string, Holding[]> {
  const forParts = wordsForParts([...waiting, ...holding].flatMap(({ statement, appliesTo }) => [statement, appliesTo ?? '']))
  const known = holding.map((one) => ({ one, words: weighed(one.statement, forParts), parts: partsIn(wholeText(one)) }))
  const uses = new Map<string, number>()
  for (const { words } of known) for (const word of words.keys()) uses.set(word, (uses.get(word) ?? 0) + 1)
  const worth = (word: string): number => 1 / (1 + Math.log10(uses.get(word) ?? 1))

  return new Map(
    waiting.map((asked) => {
      const { id, folder, replaces } = asked
      const [words, parts] = [weighed(asked.statement, forParts), partsIn(wholeText(asked))]
      const others = known
        .filter(({ one }) => one.id !== id && !replaces.includes(one.id))
        .map((entry) => {
          const inFolder = folder !== null && entry.one.folder === folder
          const likeness = alike(words, entry.words, worth)
          const rank = likeness + (inFolder ? SAME_FOLDER_FIRST : 0) - (isDisjoint(parts, entry.parts) ? ANOTHER_PART_LAST : 0)
          return { one: entry.one, inFolder, likeness, rank }
        })
        .sort((a, b) => b.rank - a.rank || b.one.number - a.one.number)
      const folderKnows = others.some(({ inFolder, likeness }) => inFolder && likeness >= ALIKE_IN_ONE_FOLDER)
      const elsewhere = folderKnows ? ALIKE_THOUGH_THE_FOLDER_KNOWS : ALIKE_ANYWHERE
      const near = others.filter(({ inFolder, likeness }) => likeness >= (inFolder ? ALIKE_IN_ONE_FOLDER : elsewhere))
      const rest = replaces.length === 0 && !folderKnows ? others.filter(({ inFolder }) => inFolder) : []
      return [id, [...rest.slice(0, near.length > 0 ? 1 : MOST_ALONGSIDE), ...near].slice(0, MOST_ALONGSIDE).map(({ one }) => one)]
    })
  )
}
