import {
  NotComparableError,
  type CompareFile,
  type CompareRegion,
  type PageSize,
  type PageSource,
  type RenderHandle,
  type SourceLoader,
} from './types'

export const FIXTURE_SIZE: PageSize = { width: 840, height: 594 }

type Revision = 'older' | 'newer'

const INK = '#16181d'

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width = 2): void {
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

function floorPlan(ctx: CanvasRenderingContext2D, revision: Revision): void {
  ctx.lineWidth = 6
  ctx.strokeRect(80, 70, 680, 400)
  line(ctx, 80, 270, 760, 270, 4)
  const partition = revision === 'older' ? 420 : 480
  line(ctx, partition, 70, partition, 270, 4)
  line(ctx, 250, 270, 250, 470, 4)
  line(ctx, 560, 270, 560, 470, 4)
  const doorX = 330
  line(ctx, doorX, 270, doorX, 270 + (revision === 'older' ? 44 : -44), 2)
  ctx.beginPath()
  ctx.lineWidth = 1
  ctx.arc(doorX, 270, 44, revision === 'older' ? 0 : -Math.PI / 2, revision === 'older' ? Math.PI / 2 : 0)
  ctx.stroke()
  const windows = revision === 'older' ? [160, 300] : [160, 300, 620]
  for (const x of windows) {
    ctx.lineWidth = 2
    ctx.strokeRect(x, 64, 80, 12)
  }
  ctx.lineWidth = 1
  line(ctx, 80, 510, 760, 510, 1)
  line(ctx, 80, 500, 80, 520, 1)
  line(ctx, 760, 500, 760, 520, 1)
  ctx.font = '14px sans-serif'
  ctx.fillText('6 800', 400, 504)
  ctx.font = '12px sans-serif'
  ctx.fillText('Büro 1', 150, 170)
  ctx.fillText(revision === 'older' ? 'Besprechung' : 'Besprechung (größer)', partition + 14, 170)
}

export const FIXTURE_OPENING_BOXES: ReadonlyArray<{ tag: string; size: string; box: [number, number, number, number] }> = [
  { tag: 'WD 01', size: '90/210', box: [330, 264, 44, 12] },
  { tag: 'WD 02', size: '80/120', box: [160, 64, 80, 12] },
  { tag: 'WD 03', size: '80/120', box: [300, 64, 80, 12] },
  { tag: 'WD 04', size: '90/210', box: [244, 360, 12, 44] },
  { tag: 'WD 05', size: '100/210', box: [640, 464, 80, 12] },
  { tag: 'WD 06', size: '80/120', box: [620, 64, 80, 12] },
]

function openingPlan(ctx: CanvasRenderingContext2D): void {
  ctx.font = '10px sans-serif'
  for (const { tag, size, box } of FIXTURE_OPENING_BOXES) {
    const [x, y, w, h] = box
    ctx.lineWidth = 1.5
    ctx.strokeRect(x, y, w, h)
    line(ctx, x, y, x + w, y + h, 1)
    line(ctx, x + w, y, x, y + h, 1)
    const below = y + h + 12 < 470 && y > 100
    ctx.fillText(`${tag}  ${size}`, x, below ? y + h + 12 : y - 4)
  }
}

function detailSheet(ctx: CanvasRenderingContext2D, revision: Revision): void {
  const steps = revision === 'older' ? 8 : 9
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(120, 460)
  for (let step = 0; step < steps; step += 1) {
    ctx.lineTo(120 + step * 70, 460 - step * 40)
    ctx.lineTo(190 + step * 70, 460 - step * 40)
  }
  ctx.stroke()
  line(ctx, 80, 470, 760, 470, 4)
  ctx.font = '12px sans-serif'
  ctx.fillText(`Treppe, ${steps} Steigungen`, 120, 120)
}

function titleBlock(ctx: CanvasRenderingContext2D, revision: Revision, page: number): void {
  ctx.lineWidth = 2
  ctx.strokeRect(560, 520, 240, 54)
  ctx.font = '11px sans-serif'
  ctx.fillText('Grundriss 1. OG', 570, 540)
  ctx.fillText(`Index ${revision === 'older' ? 'B' : 'C'}  ·  Blatt ${page}`, 570, 560)
}

export function paintFixtureSheet(
  canvas: HTMLCanvasElement,
  revision: Revision,
  page: number,
  scale: number,
  pixelRatio: number,
  size: PageSize = FIXTURE_SIZE,
  openings = false,
): void {
  canvas.width = Math.max(1, Math.floor(size.width * scale * pixelRatio))
  canvas.height = Math.max(1, Math.floor(size.height * scale * pixelRatio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const fit = Math.min(size.width / FIXTURE_SIZE.width, size.height / FIXTURE_SIZE.height)
  const ink = scale * pixelRatio * fit
  ctx.setTransform(ink, 0, 0, ink, 0, ((size.height - FIXTURE_SIZE.height * fit) / 2) * scale * pixelRatio)
  ctx.strokeStyle = INK
  ctx.fillStyle = INK
  ctx.lineCap = 'square'
  if (page === 1) floorPlan(ctx, revision)
  else detailSheet(ctx, revision)
  if (page === 1 && openings) openingPlan(ctx)
  titleBlock(ctx, revision, page)
}

/** A portrait sheet (a schedule, a section): side by side shows it nearly as large as one sheet. */
export const FIXTURE_PORTRAIT_SIZE: PageSize = { width: 594, height: 840 }

export function fixtureSource(revision: Revision, pageCount: number, size: PageSize = FIXTURE_SIZE, openings = false): PageSource {
  return {
    pageCount,
    pageSize: async () => size,
    render: (page, canvas, { scale, pixelRatio }): RenderHandle => {
      paintFixtureSheet(canvas, revision, page, scale, pixelRatio, size, openings)
      return { promise: Promise.resolve(), cancel: () => {} }
    },
    destroy: () => {},
  }
}

export const fixtureLoader: SourceLoader = async (file: CompareFile) => {
  const name = file.filename.toLowerCase()
  if (name.endsWith('.xlsx')) throw new NotComparableError()
  if (name.startsWith('fail')) throw new Error('fixture failure')
  const revision: Revision = name.includes('_c') || name.includes('neu') ? 'newer' : 'older'
  const pages = name.includes('-kurz') ? 1 : name.includes('-mehr') ? 3 : 2
  return fixtureSource(revision, pages, name.includes('hochformat') ? FIXTURE_PORTRAIT_SIZE : FIXTURE_SIZE, name.startsWith('twp'))
}

/** In the order a reader found them, not by importance: the compare view puts what matters first. */
export const FIXTURE_OVERLAYS: readonly CompareRegion[] = [
  {
    page: 1,
    x: 0.66,
    y: 0.87,
    w: 0.3,
    h: 0.1,
    label: 'Index C statt B',
    triage: { kind: 'sheet', sure: 0.95, matters: 0.08 },
  },
  {
    page: 1,
    x: 0.34,
    y: 0.42,
    w: 0.12,
    h: 0.18,
    label: 'Türanschlag gedreht',
    triage: { kind: 'opening', sure: 0.9, matters: 0.7 },
  },
  {
    page: 1,
    x: 0.48,
    y: 0.1,
    w: 0.14,
    h: 0.36,
    label: 'Trennwand um 60 cm versetzt',
    triage: { kind: 'layout', sure: 0.92, matters: 0.95 },
  },
  { page: 1, x: 0.72, y: 0.08, w: 0.11, h: 0.06, label: 'Neues Fenster im Norden' },
  {
    page: 2,
    x: 0.74,
    y: 0.18,
    w: 0.12,
    h: 0.2,
    label: 'Zusätzliche Steigung',
    triage: { kind: 'dimension', sure: 0.88, matters: 0.9 },
  },
]

const share = ([x, y, w, h]: readonly [number, number, number, number]) => ({
  x: x / FIXTURE_SIZE.width,
  y: y / FIXTURE_SIZE.height,
  w: w / FIXTURE_SIZE.width,
  h: h / FIXTURE_SIZE.height,
})

const WALLED = new Set(['WD 04', 'WD 05'])

export const FIXTURE_FINDINGS = {
  openings: FIXTURE_OPENING_BOXES.map(({ tag, size, box }) => ({
    page: 1,
    ...share(box),
    tag,
    size,
    side: 'older' as const,
    counterpart: WALLED.has(tag) ? ('wall' as const) : ('opening' as const),
  })).sort((a, b) => Number(b.counterpart === 'wall') - Number(a.counterpart === 'wall')),
  moves: [
    {
      page: 1,
      before: share([416, 66, 8, 208]),
      after: share([476, 66, 8, 208]),
      shift_mm: { x: 30, y: 0 },
      shift_m: { x: 0.6, y: 0 },
      scale: 20,
    },
  ],
}
