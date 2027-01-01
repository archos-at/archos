import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import * as modules from 'node:module'
import { join } from 'node:path'

const resolveWithoutExtension = (specifier, context, next) =>
  next(context.parentURL?.includes('/knowledge-story/') && /^\.\.?\/[^.]*$/.test(specifier) ? `${specifier}.ts` : specifier, context)
modules.registerHooks?.({ resolve: resolveWithoutExtension })

const { onPlan, sheets } = await import('../../website/src/lib/knowledge-story/sheets.ts')
const { HEAVY, LINE } = await import('../../website/src/lib/knowledge-story/stroke.ts')

const FILE = join(import.meta.dirname, '../ui/components/brand/floor-plan.generated.json')
const UNIT = 260
const [plan] = sheets
const [emptyFieldLeft, emptyFieldTop] = onPlan(12, 10.9)

const isInEmptyTitleField = ({ points }) => points.every(([x, y]) => x > emptyFieldLeft && y < emptyFieldTop)
const isRing = ({ points, weight }) => weight < HEAVY.weight && points.length > 8 && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.001
const building = plan.strokes.filter((stroke) => !isInEmptyTitleField(stroke) && !isRing(stroke))

const along = (axis) => building.flatMap(({ points }) => points.map((point) => point[axis]))
const [left, right, bottom, top] = [Math.min(...along(0)), Math.max(...along(0)), Math.min(...along(1)), Math.max(...along(1))]

const short = (value) => String(Math.round(value * 10) / 10)
const turns = ([x, y], i, points) => {
  const [before, after] = [points[i - 1], points[i + 1]]
  return !before || !after || Math.abs((x - before[0]) * (after[1] - y) - (y - before[1]) * (after[0] - x)) > 1e-9
}
const path = ({ points }) => points.filter(turns).map(([x, y], i) => `${i ? 'L' : 'M'}${short((x - left) * UNIT)} ${short((top - y) * UNIT)}`).join('')
const drawnWith = (pen) => building.filter(({ weight }) => pen(weight)).map(path).join('')

const drawing = {
  viewBox: `0 0 ${short((right - left) * UNIT)} ${short((top - bottom) * UNIT)}`,
  heavy: drawnWith((weight) => weight >= HEAVY.weight),
  line: drawnWith((weight) => weight >= LINE.weight && weight < HEAVY.weight),
  fine: drawnWith((weight) => weight < LINE.weight),
}
const wanted = `${JSON.stringify(drawing)}\n`

if (!existsSync(FILE) || readFileSync(FILE, 'utf8') !== wanted) {
  if (process.argv.includes('--check')) {
    console.error('floor-plan.generated.json is out of date, run node scripts/generate-floor-plan.mjs')
    process.exit(1)
  }
  writeFileSync(FILE, wanted)
}
