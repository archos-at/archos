import { diffArrays } from 'diff'

interface Hunk {
  readonly from: number
  readonly to: number
  readonly at: number
  readonly blocks: readonly string[]
}

export interface BlockEdit {
  readonly from: number
  readonly to: number
  readonly blocks: readonly number[]
}

function hunksOf(base: readonly string[], next: readonly string[]): Hunk[] {
  const hunks: Hunk[] = []
  let inBase = 0
  let inNext = 0
  let open: { from: number; to: number; at: number; blocks: string[] } | null = null
  for (const { added, removed, value, count } of diffArrays([...base], [...next])) {
    if (!added && !removed) {
      open = null
      inBase += count
      inNext += count
      continue
    }
    if (!open) {
      open = { from: inBase, to: inBase, at: inNext, blocks: [] }
      hunks.push(open)
    }
    if (removed) {
      inBase += count
      open.to = inBase
    } else {
      open.blocks.push(...value)
      inNext += count
    }
  }
  return hunks
}

const meets = (one: Hunk, other: Hunk): boolean =>
  one.from === one.to || other.from === other.to ? one.from <= other.to && other.from <= one.to : one.from < other.to && other.from < one.to

const same = (one: readonly string[], other: readonly string[]): boolean => one.length === other.length && one.every((block, at) => block === other[at])

export function editsToTake(base: readonly string[], mine: readonly string[], theirs: readonly string[]): BlockEdit[] {
  const own = hunksOf(base, mine)
  const placeInMine = (position: number): number =>
    own.reduce((at, hunk) => (hunk.to <= position && !(hunk.from === position && hunk.to === position) ? at + hunk.blocks.length - (hunk.to - hunk.from) : at), position)

  return hunksOf(base, theirs).flatMap((hunk): BlockEdit[] => {
    const blocks = hunk.blocks.map((_, index) => hunk.at + index)
    const meeting = own.filter((mineHunk) => meets(hunk, mineHunk))
    if (meeting.length === 0) return [{ from: placeInMine(hunk.from), to: placeInMine(hunk.to), blocks }]
    if (meeting.some((mineHunk) => same(mineHunk.blocks, hunk.blocks))) return []
    if (blocks.length === 0) return []
    const last = meeting[meeting.length - 1] as Hunk
    const end = last.at + last.blocks.length
    return [{ from: end, to: end, blocks }]
  })
}

export type BlockChange = { readonly kind: 'new'; readonly at: number } | { readonly kind: 'gone'; readonly at: number; readonly block: number }

export function changesBetween(before: readonly string[], now: readonly string[]): BlockChange[] {
  return hunksOf(before, now).flatMap((hunk): BlockChange[] => [
    ...Array.from({ length: hunk.to - hunk.from }, (_, index) => ({ kind: 'gone' as const, at: hunk.at, block: hunk.from + index })),
    ...hunk.blocks.map((_, index) => ({ kind: 'new' as const, at: hunk.at + index })),
  ])
}
