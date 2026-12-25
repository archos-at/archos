/** Enough of a decision to say what else holds for the same matter. */
export interface Holding {
  readonly id: string
  readonly number: number
  readonly statement: string
  readonly folder: string | null
  readonly appliesTo: string | null
}

export const MOST_ALONGSIDE = 3
/** Below this, two sentences in different folders share words by chance. */
const ALIKE = 0.35

const threes = (text: string): ReadonlySet<string> =>
  new Set(
    text
      .toLocaleLowerCase('de')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .flatMap((word) => Array.from({ length: word.length + 1 }, (_, at) => `  ${word} `.slice(at + 1, at + 4)))
  )

const alike = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  let shared = 0
  for (const part of a) if (b.has(part)) shared += 1
  return a.size + b.size === 0 ? 0 : (2 * shared) / (a.size + b.size)
}

/**
 * What already holds for the matter of each decision that waits, nearest first: the same folder, or nearly the same words.
 * It names candidates and judges nothing; whether both can hold is for the person to say.
 */
export function holdingAlongside<Waiting extends Pick<Holding, 'id' | 'statement' | 'folder'> & { readonly replaces: readonly string[] }>(
  waiting: readonly Waiting[],
  holding: readonly Holding[]
): Map<string, Holding[]> {
  const known = holding.map((one) => ({ one, words: threes(one.statement) }))
  return new Map(
    waiting.map(({ id, statement, folder, replaces }) => {
      const words = threes(statement)
      const near = known
        .filter(({ one }) => one.id !== id && !replaces.includes(one.id))
        .map((entry) => ({ one: entry.one, likeness: alike(words, entry.words) }))
        .filter(({ one, likeness }) => likeness >= ALIKE || (folder !== null && one.folder === folder))
        .sort((a, b) => b.likeness - a.likeness || b.one.number - a.one.number)
      return [id, near.slice(0, MOST_ALONGSIDE).map(({ one }) => one)]
    })
  )
}
