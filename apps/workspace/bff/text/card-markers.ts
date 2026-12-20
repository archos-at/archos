const CARD_MARKER_LINE = /^ {0,3}\[\[(?:card:(\d+)|callout)\]\][ \t]*$/
const CARD_MARKER = /\[\[(?:card:\d+|callout)\]\]/g

export type CardMarkerLabel = (number: number) => string | undefined

export const stripCardMarkers = (markdown: string, label?: CardMarkerLabel): string => {
  const lines: string[] = []
  const labelled = new Set<number>()
  for (const line of markdown.split('\n')) {
    const marker = CARD_MARKER_LINE.exec(line)
    if (marker) {
      const number = marker[1] === undefined ? undefined : Number(marker[1])
      const text = number === undefined || labelled.has(number) ? undefined : label?.(number)
      if (text === undefined || number === undefined) continue
      labelled.add(number)
      lines.push(text)
      continue
    }
    const replaced = line.replace(CARD_MARKER, '')
    const stripped = replaced === line ? line : replaced.trimEnd()
    if (stripped.trim() === '' && lines.length > 0 && lines[lines.length - 1]!.trim() === '') {
      continue
    }
    lines.push(stripped)
  }
  return lines.join('\n').trim()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

export const viewCardLabels = (cards: unknown): CardMarkerLabel | undefined => {
  if (!Array.isArray(cards)) return undefined
  return (number) => {
    const card: unknown = cards[number - 1]
    if (!isRecord(card) || card.type !== 'document_draft' || card.view !== true) return undefined
    const title = typeof card.title === 'string' ? card.title.trim() : ''
    return title ? `*${title}*` : undefined
  }
}
