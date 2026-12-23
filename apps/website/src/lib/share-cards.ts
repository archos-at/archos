import buildingModel from '../i18n/pages/building-model'
import threeHouses from '../i18n/pages/three-houses'
import type { Locale } from '../i18n/paths'
import { curve, GATES, HEIGHT, strands, WIDTH } from './check-flow'
import { compare } from './house-differences'
import { firstOrder } from './houses'
import identity from './identity'
import { sheet } from './plan-sheet'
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

const housesDrawing = (): string => {
  const houses = firstOrder.order
  const apart = new Set(compare(houses.map(({ elements }) => elements)).differences.map(({ id }) => id))
  const plan = sheet(houses.map(({ storeys }) => storeys[0]), apart, true)
  const layers = [
    ['card-ink', plan.walls],
    ['plan-apart', plan.wallsApart],
    ['card-paper', plan.openings],
    ['plan-line', plan.lines],
    ['plan-line plan-line-apart', plan.linesApart],
  ]
  return `<g transform="translate(480 104) scale(52)">${layers.map(([kind, d]) => `<path class="${kind}" d="${d}"/>`).join('')}</g>`
}

const CARDS: Record<SharePage, (locale: Locale) => string> = {
  buildingModel: (locale) => flowDrawing() + headline(buildingModel[locale].hero.title, 1000),
  threeHouses: (locale) => housesDrawing() + headline(threeHouses[locale].hero.title, 400),
}

export function shareCard(page: SharePage, locale: Locale): string {
  const { width, height } = SHARE_CARD
  const brand = outlined(identity.name.toLocaleUpperCase('de'), 26, LEFT, 78, 'card-ink')
  return `<rect class="card-paper" width="${width}" height="${height}"/>${CARDS[page](locale)}${brand}`
}
