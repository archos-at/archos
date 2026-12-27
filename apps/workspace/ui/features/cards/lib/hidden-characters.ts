export interface TextPiece {
  text: string
  hidden: boolean
}

const EMOJI = String.raw`\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?`
const LINE_OR_TAB = String.raw`\r?\n|\t`
const IN_PLACE = String.raw`${LINE_OR_TAB}|${EMOJI}(?:\u200D${EMOJI})*|[0-9#*]\uFE0F\u20E3`
const INVISIBLE = String.raw`[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]`
const PIECES = new RegExp(String.raw`${IN_PLACE}|(?<hidden>(?:(?!${LINE_OR_TAB})${INVISIBLE})+)`, 'gu')

const codeOf = (character: string): string => `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`

/** The text with each run of characters nobody can see, or that turn the reading direction, spelled out by its codes. */
export function piecesOf(text: string): TextPiece[] {
  const pieces: TextPiece[] = []
  let from = 0
  for (const match of text.matchAll(PIECES)) {
    const run = match.groups?.hidden
    if (!run) continue
    if (match.index > from) pieces.push({ text: text.slice(from, match.index), hidden: false })
    pieces.push({ text: [...run].map(codeOf).join(' '), hidden: true })
    from = match.index + run.length
  }
  if (from < text.length) pieces.push({ text: text.slice(from), hidden: false })
  return pieces
}

export function holdsHidden(value: unknown): boolean {
  if (typeof value === 'string') return piecesOf(value).some(({ hidden }) => hidden)
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some((entry) => entry.some(holdsHidden))
}
