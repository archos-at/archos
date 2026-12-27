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

const LIGHT = '#9a9da3'

function wall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.clip()
  ctx.strokeStyle = LIGHT
  for (let at = Math.floor((x + y) / 5) * 5; at < x + y + w + h; at += 5) line(ctx, at - y, y, at - y - h, y + h, 0.5)
  ctx.restore()
  ctx.lineWidth = 1.4
  ctx.strokeRect(x, y, w, h)
}

function glazing(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  ctx.fillStyle = '#fff'
  ctx.fillRect(x, y, w, 10)
  ctx.fillStyle = INK
  ctx.lineWidth = 0.8
  ctx.strokeRect(x, y, w, 10)
  line(ctx, x, y + 5, x + w, y + 5, 0.6)
}

function door(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, into: 'up' | 'down'): void {
  ctx.fillStyle = '#fff'
  ctx.fillRect(x, y - 4, width, 8)
  ctx.fillStyle = INK
  const sign = into === 'up' ? -1 : 1
  line(ctx, x, y, x, y + sign * width, 1.4)
  ctx.lineWidth = 0.6
  ctx.beginPath()
  ctx.arc(x, y, width, into === 'up' ? -Math.PI / 2 : 0, into === 'up' ? 0 : Math.PI / 2)
  ctx.stroke()
}

function desk(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = LIGHT
  ctx.lineWidth = 0.8
  ctx.strokeRect(x, y, 56, 26)
  ctx.beginPath()
  ctx.arc(x + 28, y + 38, 8, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = INK
}

function floorPlan(ctx: CanvasRenderingContext2D, revision: Revision): void {
  const older = revision === 'older'
  const partition = older ? 420 : 480
  wall(ctx, 80, 64, 680, 10)
  wall(ctx, 80, 464, 680, 10)
  wall(ctx, 80, 64, 10, 410)
  wall(ctx, 750, 64, 10, 410)
  wall(ctx, 90, 267, 660, 6)
  wall(ctx, partition - 3, 74, 6, 193)
  wall(ctx, 247, 273, 6, 191)
  wall(ctx, 557, 273, 6, 191)
  for (const x of older ? [160, 300] : [160, 300, 620]) glazing(ctx, x, 64, 80)
  for (const x of [130, 370, 620]) glazing(ctx, x, 464, 80)
  door(ctx, 330, 270, 44, older ? 'down' : 'up')
  door(ctx, 180, 270, 36, 'down')
  door(ctx, 620, 270, 36, 'down')
  for (const [x, y] of [[130, 100], [230, 100], [120, 390], [300, 390], [440, 390], [620, 390]]) desk(ctx, x, y)
  ctx.strokeStyle = LIGHT
  for (const x of [80, 250, 560, 760]) {
    ctx.setLineDash([10, 3, 2, 3])
    line(ctx, x, 40, x, 500, 0.4)
    ctx.setLineDash([])
  }
  ctx.strokeStyle = INK
  line(ctx, 80, 510, 760, 510, 0.6)
  for (const x of [80, 250, 560, 760]) line(ctx, x, 505, x, 515, 0.6)
  ctx.font = '10px sans-serif'
  ctx.fillText('1 700', 152, 505)
  ctx.fillText('3 100', 392, 505)
  ctx.fillText('2 000', 648, 505)
  ctx.font = '12px sans-serif'
  ctx.fillText('Büro 1', 150, 200)
  ctx.fillText('Besprechung', 590, 200)
  ctx.fillText('Büro 2', 150, 340)
  ctx.fillText('Büro 3', 385, 340)
  ctx.fillText('Archiv', 640, 340)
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
  region = { x: 0, y: 0, width: size.width * scale, height: size.height * scale },
): void {
  canvas.width = Math.max(1, Math.floor(region.width * pixelRatio))
  canvas.height = Math.max(1, Math.floor(region.height * pixelRatio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const fit = Math.min(size.width / FIXTURE_SIZE.width, size.height / FIXTURE_SIZE.height)
  const ink = scale * pixelRatio * fit
  ctx.setTransform(
    ink,
    0,
    0,
    ink,
    -region.x * pixelRatio,
    (((size.height - FIXTURE_SIZE.height * fit) / 2) * scale - region.y) * pixelRatio,
  )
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
    render: (page, canvas, { scale, pixelRatio, region }): RenderHandle => {
      paintFixtureSheet(canvas, revision, page, scale, pixelRatio, size, openings, region)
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
    x: 0.6595,
    y: 0.8653,
    w: 0.3,
    h: 0.1111,
    label: 'Index C statt B',
    triage: { kind: 'sheet', sure: 0.95, matters: 0.08 },
  },
  {
    page: 1,
    x: 0.3833,
    y: 0.3704,
    w: 0.0714,
    h: 0.1684,
    label: 'Türanschlag gedreht',
    triage: { kind: 'opening', sure: 0.9, matters: 0.7 },
  },
  {
    page: 1,
    x: 0.4881,
    y: 0.1145,
    w: 0.0952,
    h: 0.3434,
    label: 'Trennwand um 60 cm versetzt',
    triage: { kind: 'layout', sure: 0.92, matters: 0.95 },
  },
  { page: 1, x: 0.7286, y: 0.0943, w: 0.1143, h: 0.0438, label: 'Neues Fenster im Norden' },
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

const WALLED = new Set(['WD 04', 'WD 05', 'WD 06'])

export const FIXTURE_FINDINGS = {
  openings: FIXTURE_OPENING_BOXES.map(({ tag, size, box }) => ({
    page: 1,
    ...share(box),
    tag,
    size,
    side: tag === 'WD 06' ? ('newer' as const) : ('older' as const),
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
