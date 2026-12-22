/** The cards that draw a figure from their own fields alone: no request, no viewer, no decision. */
export const DRAWN_CARD_TYPES = [
  'formula',
  'calculation',
  'building_section',
  'stair_diagram',
  'dimension_diagram',
  'setback_plan',
  'egress_diagram',
  'daylight_incidence',
  'guardrail_check',
  'fire_access_plan',
] as const
export type DrawnCardType = (typeof DRAWN_CARD_TYPES)[number]

const drawn: ReadonlySet<unknown> = new Set(DRAWN_CARD_TYPES)

export function isDrawnCard<T extends { type: string }>(card: T): card is Extract<T, { type: DrawnCardType }> {
  return drawn.has(card.type)
}

type CardRecord = Record<string, unknown>

const isRecord = (value: unknown): value is CardRecord => typeof value === 'object' && value !== null && !Array.isArray(value)

function draws(card: CardRecord): boolean {
  if (card.type !== 'surface') return drawn.has(card.type)
  return Array.isArray(card.components) && card.components.some((part) => isRecord(part) && drawn.has(part.component))
}

function withoutExcerpts(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutExcerpts)
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, key === 'excerpt' ? null : withoutExcerpts(field)]))
}

/** The stored cards of an answer that draw something, for a reader outside the office: a standard's own sentence may not leave. */
export function drawnCardsOf(cards: unknown): CardRecord[] {
  return Array.isArray(cards) ? cards.filter((card): card is CardRecord => isRecord(card) && draws(card)).map((card) => withoutExcerpts(card) as CardRecord) : []
}
