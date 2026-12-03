import type { CompareChange, CompareFacts, CompareFigureChange, CompareRegion } from '@/lib/documents/revision-compare-types'

type Words = (key: string, values?: Record<string, string | number>) => string

const figureWords = (t: Words, figure: CompareFigureChange): string => {
  if (figure.kind === 'changed') return t('compare.figureChanged', { before: figure.before ?? '', after: figure.after ?? '' })
  if (figure.kind === 'added') return t('compare.figureAdded', { after: figure.after ?? '' })
  return t('compare.figureRemoved', { before: figure.before ?? '' })
}

export function changeWords(t: Words, change: CompareChange): string {
  if (change.markup) return t('compare.markupAdded')
  const parts = change.figures.map((figure) => figureWords(t, figure))
  if (change.more_figures > 0) parts.push(t('compare.moreFigures', { count: change.more_figures }))
  if (change.lines) parts.push(t(`compare.lines.${change.lines}`))
  const text = parts.join(', ') || t('compare.someChange')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const wordedRegions = (t: Words, regions: readonly CompareRegion[]): CompareRegion[] =>
  regions.map((region) => (region.change ? { ...region, label: changeWords(t, region.change) } : region))

export function factsWords(t: Words, facts: CompareFacts): string[] {
  const lines = facts.places === 0 ? [t('compare.factsSame')] : [t('compare.factsPlaces', { count: facts.places })]
  if (facts.shifted) lines.push(t('compare.factsShifted', { count: facts.anchors }))
  if (facts.unmarked > 0) lines.push(t('compare.factsUnmarked', { count: facts.unmarked }))
  if (facts.markups > 0) lines.push(t('compare.factsMarkups', { count: facts.markups }))
  return lines
}
