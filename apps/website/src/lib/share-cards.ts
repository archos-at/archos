import assistants from '../i18n/pages/assistants'
import buildingModel from '../i18n/pages/building-model'
import type { Locale } from '../i18n/paths'
import { curve, GATES, HEIGHT, strands, WIDTH } from './check-flow'
import * as fan from './fan'
import identity from './identity'
import type { SharePage } from './share-card-path'
import { outlined, wrapped } from './text-outline'

export const SHARE_CARD = { width: 1200, height: 630 } as const
const LEFT = 64
const HEADLINE = 68

const headline = (text: string, width: number): string =>
  wrapped(text, HEADLINE, width).map((line, i) => outlined(line, HEADLINE, LEFT, 164 + i * 76, 'card-ink')).join('')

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
  const [across, down, top] = [1.04, 0.47, 346]
  const at = (y: number): number => top + y * down
  const lines = fan.lines().map(({ kind, d }) => `<path class="fan-${kind}" d="${d}"/>`).join('')
  return [
    `<g transform="translate(${LEFT} ${top}) scale(${across} ${down})">${lines}</g>`,
    `<circle class="card-ink" cx="${LEFT + 14}" cy="${at(fan.HEIGHT / 2)}" r="16"/>`,
    `<circle class="fan-end" cx="${LEFT + fan.WIDTH * across}" cy="${at(fan.heightOf(fan.FOUND))}" r="12"/>`,
  ].join('')
}

const CARDS: Record<SharePage, (locale: Locale) => string> = {
  assistants: (locale) => fanDrawing() + headline(assistants[locale].hero.title, 1000),
  buildingModel: (locale) => flowDrawing() + headline(buildingModel[locale].hero.title, 1000),
}

export function shareCard(page: SharePage, locale: Locale): string {
  const { width, height } = SHARE_CARD
  const brand = outlined(identity.name.toLocaleUpperCase('de'), 26, LEFT, 78, 'card-ink')
  return `<rect class="card-paper" width="${width}" height="${height}"/>${CARDS[page](locale)}${brand}`
}
