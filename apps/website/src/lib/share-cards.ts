import { format } from '../i18n/format'
import buildingClass from '../i18n/pages/building-class'
import buildingModel from '../i18n/pages/building-model'
import guidelineEditions from '../i18n/pages/guideline-editions'
import type { Locale } from '../i18n/paths'
import shapes from '../data/territory-shapes.json'
import { EXAMPLE_BUILDING } from './building-class'
import { curve, GATES, HEIGHT, strands, WIDTH } from './check-flow'
import { landscapeDrawing, resized } from './class-landscape'
import { editionFill, editionPatterns } from './edition-patterns'
import { ENERGY_GUIDELINE, holdersOf } from './guideline-editions'
import identity from './identity'
import type { SharePage } from './share-card-path'
import { outlined, widthOf, wrapped } from './text-outline'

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

const LABEL_SIZE: Record<string, number> = { 'land-name': 34, 'land-measure': 22, 'land-size': 0 }

function classDrawing(locale: Locale): string {
  const { result, drawing } = buildingClass[locale]
  const building = resized(EXAMPLE_BUILDING, 24, 4)
  const level = format(drawing.level, { level: new Intl.NumberFormat(locale).format(building.escapeLevel) })
  return landscapeDrawing(building, SHARE_CARD, { short: result.short, level, length: '' })
    .replace(/<text class="([^"]*)" x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)">([^<]*)<\/text>/g, (_match, kind: string, x: string, y: string, anchor: string, value: string) => {
      const size = LABEL_SIZE[kind.split(' ')[0]]
      return size ? outlined(value, size, Number(x) - (anchor === 'end' ? widthOf(value, size) + 24 : 0), Number(y), kind) : ''
    })
}

function mapDrawing(): string {
  const [id, scale] = ['card', 640 / shapes.width]
  const outline = shapes.territories as Record<string, { path: string }>
  const areas = holdersOf(ENERGY_GUIDELINE).flatMap(({ edition, territories }) =>
    territories.map(({ slug }) => {
      const fill = editionFill(id, edition)
      return `<path class="${fill ? 'edition-area' : 'edition-solid'}" ${fill ? `fill="${fill}"` : ''} d="${outline[slug].path}"/>`
    }))
  return `<defs>${editionPatterns(id)}</defs><g transform="translate(500 ${590 - shapes.height * scale}) scale(${scale})">${areas.join('')}</g>`
}

const CARDS: Record<SharePage, (locale: Locale) => string> = {
  buildingModel: (locale) => flowDrawing() + headline(buildingModel[locale].hero.title, 1000),
  buildingClass: (locale) => classDrawing(locale) + headline(buildingClass[locale].hero.title, 1000),
  guidelineEditions: (locale) => mapDrawing() + headline(guidelineEditions[locale].hero.title, 780),
}

export function shareCard(page: SharePage, locale: Locale): string {
  const { width, height } = SHARE_CARD
  const brand = outlined(identity.name.toLocaleUpperCase('de'), 26, LEFT, 78, 'card-ink')
  return `<rect class="card-paper" width="${width}" height="${height}"/>${CARDS[page](locale)}${brand}`
}
