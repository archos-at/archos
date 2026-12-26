import assistants from '../i18n/pages/assistants'
import buildingModel from '../i18n/pages/building-model'
import { GLOSSARY_SLUGS, STATE_SLUGS, type GlossarySlug, type StateSlug, type Topic } from '../i18n/knowledge-paths'
import type { Locale } from '../i18n/paths'
import { curve, GATES, HEIGHT, strands, WIDTH } from './check-flow'
import * as fan from './fan'
import identity from './identity'
import { mapCard } from './region-map'
import { sectionCard } from './section-drawing'
import type { SharePage } from './share-card-path'
import { outlined, wrapped } from './text-outline'
import { topicCopy } from './topics'

export const SHARE_CARD = { width: 1200, height: 630 } as const
const LEFT = 64
const HEADLINE_SIZES = [68, 60, 52, 46]
const HEADLINE_LINES = 2

export function headlineOf(text: string): { size: number; lines: string[] } {
  const fits = HEADLINE_SIZES.map((size) => ({ size, lines: wrapped(text, size, SHARE_CARD.width - 2 * LEFT) }))
  return fits.find(({ lines }) => lines.length <= HEADLINE_LINES) ?? fits[fits.length - 1]
}

const headline = (text: string): string => {
  const { size, lines } = headlineOf(text)
  return lines.map((line, i) => outlined(line, size, LEFT, 96 + size + i * size * 1.12, 'card-ink')).join('')
}

const flowDrawing = (): string => {
  const [across, down, top] = [SHARE_CARD.width / WIDTH, 0.78, 300]
  const flow = strands()
  const lines = (kind: string, wrong: boolean): string =>
    `<path class="${kind}" d="${flow.filter(({ stoppedAt }) => (stoppedAt !== null) === wrong).map(({ points }) => curve(points)).join('')}"/>`
  const ends = flow.filter(({ stoppedAt }) => stoppedAt !== null).map(({ points }) => points[points.length - 1])
  return [
    `<g transform="translate(0 ${top}) scale(${across} ${down})">`,
    lines('flow-kept', false),
    lines('flow-stopped', true),
    `<path class="flow-gate" d="${GATES.map((x) => `M${x} 0V${HEIGHT}`).join('')}"/></g>`,
    ...ends.map(([x, y]) => `<circle class="flow-end" cx="${x * across}" cy="${top + y * down}" r="8"/>`),
  ].join('')
}

const fanDrawing = (): string => {
  const [across, down, top] = [1.04, 0.62, 270]
  const at = (y: number): number => top + y * down
  const lines = fan.lines().map(({ kind, d }) => `<path class="fan-${kind}" d="${d}"/>`).join('')
  return [
    `<g transform="translate(${LEFT} ${top}) scale(${across} ${down})">${lines}</g>`,
    `<circle class="card-ink" cx="${LEFT + 14}" cy="${at(fan.HEIGHT / 2)}" r="16"/>`,
    `<circle class="fan-end" cx="${LEFT + fan.WIDTH * across}" cy="${at(fan.heightOf(fan.FOUND))}" r="12"/>`,
  ].join('')
}

const CARDS: Record<SharePage, (locale: Locale) => string> = {
  assistants: (locale) => fanDrawing() + headline(assistants[locale].hero.title),
  buildingModel: (locale) => flowDrawing() + headline(buildingModel[locale].hero.title),
}

const card = (drawing: string): string => {
  const { width, height } = SHARE_CARD
  const brand = outlined(identity.name.toLocaleUpperCase('de'), 26, LEFT, 78, 'card-ink')
  return `<rect class="card-paper" width="${width}" height="${height}"/>${drawing}${brand}`
}

export const shareCard = (page: SharePage, locale: Locale): string => card(CARDS[page](locale))

const isState = (slug: string): slug is StateSlug => (STATE_SLUGS as readonly string[]).includes(slug)

const isGlossary = (slug: string): slug is GlossarySlug => (GLOSSARY_SLUGS as readonly string[]).includes(slug)

const topicDrawing = (topic: Topic): string => {
  const slug = topic.split('/')[1]
  if (topic.startsWith('state/') && isState(slug)) return mapCard(slug)
  if (topic.startsWith('glossary/') && isGlossary(slug)) return sectionCard(slug) ?? ''
  return ''
}

export const topicShareCard = (topic: Topic, locale: Locale): string => card(topicDrawing(topic) + headline(topicCopy(topic, locale).heading))
