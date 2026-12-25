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

/** An opening word is a capital whatever it is, so a short one such as "Der" says nothing. */
const opensASentence = (text: string, at: number): boolean => /(?:^|[.!?:])\s*$/u.test(text.slice(0, at))

function weighed(text: string, forParts: ReadonlySet<string>): Words {
  const words = [...text.matchAll(/\p{L}[\p{L}\p{M}]*/gu)].map(({ 0: word, index }) => ({ word, opens: opensASentence(text, index) }))
  const namesThingsInCapitals = words.some(({ word, opens }) => !opens && /^\p{Lu}\p{Ll}/u.test(word))
  const weights = new Map<string, number>()
  for (const { word, opens } of words) {
    const small = /^\p{Ll}/u.test(word)
    if (word.length < (small || opens ? 4 : 3) || forParts.has(plain(word))) continue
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

interface Known {
  readonly one: Holding
  readonly total: number
  readonly parts: ReadonlySet<string>
}

/** The words of all that holds, each compared once with a word of what waits however many decisions use either. */
function lexiconOf(holding: readonly Holding[], forParts: ReadonlySet<string>) {
  const usedBy = new Map<string, { at: number; weight: number }[]>()
  const weights = holding.map(({ statement }) => weighed(statement, forParts))
  weights.forEach((words, at) => {
    for (const [word, weight] of words) {
      const uses = usedBy.get(word)
      if (uses) uses.push({ at, weight })
      else usedBy.set(word, [{ at, weight }])
    }
  })
  const worth = (word: string): number => 1 / (1 + Math.log10(usedBy.get(word)?.length ?? 1))
  const total = (words: Words): number => [...words].reduce((sum, [word, weight]) => sum + weight * worth(word), 0)
  const known: Known[] = holding.map((one, at) => ({ one, total: total(weights[at]!), parts: partsIn(wholeText(one)) }))

  const compared = new Map<string, { word: string; same: number }[]>()
  const like = (asked: string): { word: string; same: number }[] => {
    const found = compared.get(asked) ?? [...usedBy.keys()].map((word) => ({ word, same: sameWord(word, asked) })).filter(({ same }) => same > 0)
    compared.set(asked, found)
    return found
  }

  const likenessByPlace = (words: Words): ReadonlyMap<number, number> => {
    const asked = new Map<string, { same: number; weight: number }[]>()
    for (const [other, weight] of words) for (const { word, same } of like(other)) asked.set(word, [...(asked.get(word) ?? []), { same, weight }])
    const shared = new Map<number, number>()
    for (const [word, matches] of asked) {
      for (const { at, weight } of usedBy.get(word) ?? []) {
        const most = Math.max(...matches.map((match) => match.same * Math.min(match.weight, weight)))
        shared.set(at, (shared.get(at) ?? 0) + most * worth(word))
      }
    }
    const whole = total(words)
    return new Map([...shared].map(([at, sum]) => [at, Math.min(1, sum / Math.min(whole, known[at]!.total))]))
  }
  return { known, likenessByPlace }
}

const isDisjoint = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size > 0 && b.size > 0 && ![...a].some((one) => b.has(one))
const wholeText = ({ statement, appliesTo }: Pick<WaitingOne, 'statement' | 'appliesTo'>): string => `${statement} ${appliesTo ?? ''}`

export function holdingAlongside(waiting: readonly WaitingOne[], holding: readonly Holding[], { folderAlone = true }: { readonly folderAlone?: boolean } = {}): Map<string, Holding[]> {
  const forParts = wordsForParts([...waiting, ...holding].flatMap(({ statement, appliesTo }) => [statement, appliesTo ?? '']))
  const { known, likenessByPlace } = lexiconOf(holding, forParts)
  const inFolders = new Map<string | null, number[]>()
  known.forEach(({ one }, at) => (inFolders.get(one.folder) ?? inFolders.set(one.folder, []).get(one.folder)!).push(at))

  return new Map(
    waiting.map((asked) => {
      const { id, folder, replaces } = asked
      const likely = likenessByPlace(weighed(asked.statement, forParts))
      const parts = partsIn(wholeText(asked))
      const others = [...new Set([...[...likely].flatMap(([at, likeness]) => (likeness >= ALIKE_ANYWHERE ? [at] : [])), ...(folder === null ? [] : (inFolders.get(folder) ?? []))])]
        .map((at) => ({ ...known[at]!, likeness: likely.get(at) ?? 0 }))
        .filter(({ one }) => one.id !== id && !replaces.includes(one.id))
        .map(({ one, likeness, parts: theirs }) => {
          const inFolder = folder !== null && one.folder === folder
          const rank = likeness + (inFolder ? SAME_FOLDER_FIRST : 0) - (isDisjoint(parts, theirs) ? ANOTHER_PART_LAST : 0)
          return { one, inFolder, likeness, rank }
        })
        .sort((a, b) => b.rank - a.rank || b.one.number - a.one.number)
      const folderKnows = others.some(({ inFolder, likeness }) => inFolder && likeness >= ALIKE_IN_ONE_FOLDER)
      const elsewhere = folderKnows ? ALIKE_THOUGH_THE_FOLDER_KNOWS : ALIKE_ANYWHERE
      const near = others.filter(({ inFolder, likeness }) => likeness >= (inFolder ? ALIKE_IN_ONE_FOLDER : elsewhere))
      const rest = folderAlone && replaces.length === 0 && !folderKnows ? others.filter(({ inFolder }) => inFolder) : []
      return [id, [...rest.slice(0, near.length > 0 ? MOST_ALONGSIDE - 1 : MOST_ALONGSIDE), ...near].slice(0, MOST_ALONGSIDE).map(({ one }) => one)]
    })
  )
}
