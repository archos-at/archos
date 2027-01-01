/**
 * Projects the website's house and document sheets (apps/website/src/lib/knowledge-story) onto the flat
 * lines the onboarding draws, so the product's first screens continue the drawing the website showed.
 *
 *   node scripts/generate-onboarding-drawings.mjs          write the files
 *   node scripts/generate-onboarding-drawings.mjs --check  exit 1 when one is out of date
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import * as modules from 'node:module'
import { join } from 'node:path'

/** The website's TypeScript names its neighbours without an extension, which plain Node does not resolve. */
modules.registerHooks?.({
  resolve: (specifier, context, next) =>
    next(context.parentURL?.includes('/knowledge-story/') && /^\.\.?\/[^.]*$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})

const { house, SITE } = await import('../../website/src/lib/knowledge-story/house.ts')
const { corners, onScreen, seenFrom, tilt, turned } = await import('../../website/src/lib/knowledge-story/space.ts')
const { sheets } = await import('../../website/src/lib/knowledge-story/sheets.ts')
const { edges, HEAVY, LINE } = await import('../../website/src/lib/knowledge-story/stroke.ts')

const BRAND = join(import.meta.dirname, '../ui/components/brand')
const TOLERANCE = 0.12

const penOf = ({ weight }) => (weight >= HEAVY.weight ? 'heavy' : weight >= LINE.weight ? 'line' : 'fine')
const short = (value) => String(Math.round(value * 10) / 10)
const path = (spots) => spots.map(([x, y], i) => `${i ? 'L' : 'M'}${short(x)} ${short(y)}`).join('')

/** The fewest points that keep a bent line within TOLERANCE of itself (Douglas and Peucker). */
function needed(spots) {
  const [first, last] = [spots[0], spots[spots.length - 1]]
  const [dx, dy] = [last[0] - first[0], last[1] - first[1]]
  const length = Math.hypot(dx, dy)
  const away = ([x, y]) =>
    length < TOLERANCE ? Math.hypot(x - first[0], y - first[1]) : Math.abs(dx * (y - first[1]) - dy * (x - first[0])) / length
  const furthest = spots.reduce((best, spot, i) => (away(spot) > away(spots[best]) ? i : best), 0)
  if (spots.length < 3 || away(spots[furthest]) <= TOLERANCE) return [first, last]
  return [...needed(spots.slice(0, furthest + 1)).slice(0, -1), ...needed(spots.slice(furthest))]
}

function flatten(project) {
  return {
    line: (stroke) => ({ pen: penOf(stroke), d: path(needed(stroke.points.map(project))) }),
    face: (at) => `${path(at.map(project))}Z`,
  }
}

/** Where the website's house has somebody standing in it: a form is filled in beside an empty one. */
const PEOPLE = [7, 10]

function houseDrawing() {
  const frame = { wide: 800, high: 520, unit: 28.5, eye: 62 }
  const turn = seenFrom(37, 21)
  const { x: [west, east], z: [north, south] } = SITE
  const middle = turned(turn, [(west + east) / 2, 2.1, (north + south) / 2])
  const { line, face } = flatten((at) => {
    const [x, y, z] = turned(turn, at)
    const unit = (frame.unit * frame.eye) / (frame.eye - (z - middle[2]))
    return [frame.wide / 2 + (x - middle[0]) * unit, frame.high / 2 - (y - middle[1]) * unit]
  })
  return {
    viewBox: `0 0 ${frame.wide} ${frame.high}`,
    site: edges([[west, 0, north], [east, 0, north], [east, 0, south], [west, 0, south]], LINE).map(line),
    parts: house.filter((_, i) => !PEOPLE.includes(i)).map(({ faces, strokes }) => ({
      faces: faces.map(({ corners: at, shade }) => ({ d: face(at), shade })),
      lines: strokes.map(line),
    })),
  }
}

const SHEETS = { project: [2, 1.12], documents: [0, 0.95], question: [5, 1.12] }

function sheetDrawings() {
  const frame = { wide: 180, high: 120, unit: 50 }
  const turn = tilt(-9, 13, -3)
  const drawn = Object.entries(SHEETS).map(([name, [index, scale]]) => {
    const sheet = sheets[index]
    const { line, face } = flatten((at) => onScreen({ x: frame.wide / 2, y: frame.high / 2, unit: frame.unit * scale }, turned(turn, at)))
    return [name, { paper: face(corners(sheet)), lines: [...edges(corners(sheet), LINE), ...sheet.strokes].map(line) }]
  })
  return { viewBox: `0 0 ${frame.wide} ${frame.high}`, sheets: Object.fromEntries(drawn) }
}

const FILES = { 'house-drawing.generated.json': houseDrawing(), 'sheet-drawings.generated.json': sheetDrawings() }

const stale = Object.entries(FILES).filter(([name, drawing]) => {
  const file = join(BRAND, name)
  const wanted = `${JSON.stringify(drawing)}\n`
  if (existsSync(file) && readFileSync(file, 'utf8') === wanted) return false
  if (!process.argv.includes('--check')) writeFileSync(file, wanted)
  return true
})
if (process.argv.includes('--check') && stale.length > 0) {
  console.error(`out of date, run node scripts/generate-onboarding-drawings.mjs: ${stale.map(([name]) => name).join(', ')}`)
  process.exit(1)
}
