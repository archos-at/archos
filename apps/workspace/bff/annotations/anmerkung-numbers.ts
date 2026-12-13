export const CHANGE_NUMBERS_FROM = 1_000_000

export interface NumbersTaken {
  anmerkung: number | string | null
  change: number | string | null
  anmerkungen: number | string
  changes: number | string
}

type Numbered = { kind: string }

const isChange = (mark: Numbered): boolean => mark.kind === 'change'

/** Anmerkungen number on after their highest number or floor, changes apart from CHANGE_NUMBERS_FROM up, each within the limit. */
export function numbersAfter(
  taken: NumbersTaken | undefined,
  marks: readonly Numbered[],
  limit: number
): ((mark: Numbered) => number) | 'limit' {
  const changes = marks.filter(isChange).length
  if (Number(taken?.anmerkungen ?? 0) + marks.length - changes > limit || Number(taken?.changes ?? 0) + changes > limit) {
    return 'limit'
  }
  const given = {
    anmerkung: Number(taken?.anmerkung ?? 0),
    change: Math.max(Number(taken?.change ?? 0), CHANGE_NUMBERS_FROM),
  }
  return (mark) => (isChange(mark) ? ++given.change : ++given.anmerkung)
}
