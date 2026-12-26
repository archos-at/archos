import { house } from '../lib/knowledge-story/house'
import { onPlan, sheets } from '../lib/knowledge-story/sheets'
import { clamp, corners, during, eased, mix, onScreen, placed, type Frame, type Pose, type Spot, type Vec } from '../lib/knowledge-story/space'
import {
  apart, BEFORE, built, CHECKED, drawn, firstView, deviation, houseView, INFORMING, LAID_DOWN, LAST, LENGTH, linkPoint, links, MARK, markRing, RESTS, scrolledAt, sheetPose, solid, sweptTo, thread, timeAt,
  type Shape,
} from '../lib/knowledge-story/story'
import { POINTS, type Stroke } from '../lib/knowledge-story/stroke'

const FOLLOW_MS = 90
const SETTLED = 0.0004
const CHUNK = 8
const BELOW_TEXT = 24

interface Line {
  sheet: number
  onSheet: Stroke
  inHouse: Stroke
  part: number
  share: number
  again: boolean
}

const onSheets = sheets.flatMap(({ strokes }, sheet) => strokes.map((stroke) => ({ stroke, sheet })))
const inHouse = house.flatMap(({ strokes }, part) => strokes.map((stroke) => ({ stroke, part })))
const COUNT = Math.max(onSheets.length, inHouse.length)
const lines: Line[] = Array.from({ length: COUNT }, (_, i) => {
  const from = Math.floor((i * onSheets.length) / COUNT)
  const to = Math.floor((i * inHouse.length) / COUNT)
  return {
    sheet: onSheets[from].sheet,
    onSheet: onSheets[from].stroke,
    inHouse: inHouse[to].stroke,
    part: inHouse[to].part,
    share: i / COUNT,
    again: i > 0 && Math.floor(((i - 1) * onSheets.length) / COUNT) === from,
  }
})
const linesOfSheet = sheets.map((_, sheet) => lines.filter((line) => line.sheet === sheet))
const linesOfPart = house.map((_, part) => lines.filter((line) => line.part === part))

interface Colours {
  ink: string
  paper: string
  mark: string
}

function painter(pen: CanvasRenderingContext2D, frame: Frame, colours: Colours) {
  const middle = ([ax, ay]: Spot, [bx, by]: Spot): Spot => [(ax + bx) / 2, (ay + by) / 2]
  const trace = (spots: readonly Spot[], curved = false): void => {
    const end = spots[spots.length - 1]
    const closed = curved && spots.length > 3 && Math.hypot(end[0] - spots[0][0], end[1] - spots[0][1]) < 0.01
    const seam = middle(spots[0], spots[1])
    pen.beginPath()
    pen.moveTo(...(closed ? seam : spots[0]))
    for (let i = 1; i < spots.length; i += 1) {
      const [[x, y], next] = [spots[i], spots[i + 1]]
      if (curved && next) pen.quadraticCurveTo(x, y, ...middle(spots[i], next))
      else if (closed) pen.quadraticCurveTo(x, y, ...seam)
      else pen.lineTo(x, y)
    }
  }
  const line = (spots: readonly Spot[], weight: number, tone: number, { colour = 'ink', curved = false }: { colour?: keyof Colours; curved?: boolean } = {}): void => {
    if (tone <= 0.004 || spots.length < 2) return
    trace(spots, curved)
    pen.globalAlpha = Math.min(1, tone)
    pen.strokeStyle = colours[colour]
    pen.lineWidth = weight
    pen.stroke()
  }
  const fill = (spots: readonly Spot[], tone: number, colour: keyof Colours = 'paper'): void => {
    if (tone <= 0.004) return
    trace(spots)
    pen.closePath()
    pen.globalAlpha = tone
    pen.fillStyle = colours[colour]
    pen.fill()
  }
  const dot = ([x, y]: Spot, reach: number, tone: number, open = false): void => {
    if (tone <= 0.004) return
    pen.beginPath()
    pen.arc(x, y, reach, 0, Math.PI * 2)
    pen.globalAlpha = tone
    pen.fillStyle = open ? colours.paper : colours.ink
    pen.fill()
    if (!open) return
    pen.strokeStyle = colours.ink
    pen.lineWidth = 1.4
    pen.stroke()
  }
  const spot = (at: Vec): Spot => onScreen(frame, at)
  return { line, fill, dot, spot }
}
type Painter = ReturnType<typeof painter>

const part = <T>(list: readonly T[], share: number): readonly T[] => (share >= 1 ? list : list.slice(0, Math.ceil(list.length * share)))

function drawStroke({ line, spot }: Painter, { points, straight, weight, tone }: Stroke, pose: Pose, share = 1, fade = 1): void {
  if (share <= 0) return
  if (straight) {
    const [a, b] = [placed(pose, points[0]), placed(pose, points[POINTS - 1])]
    line([spot(a), spot([mix(a[0], b[0], share), mix(a[1], b[1], share), mix(a[2], b[2], share)])], weight, tone * fade)
    return
  }
  line(part(points, share).map((at) => spot(placed(pose, at))), weight, tone * fade, { curved: true })
}

function drawFlying({ line, spot }: Painter, { onSheet, inHouse, share }: Line, sheet: Pose, view: Pose, there: number): void {
  const straight = onSheet.straight && inHouse.straight
  const swing = Math.sin(Math.PI * there)
  const lift = swing * (0.35 + 0.5 * Math.sin(share * 97))
  const nearer = swing * (1.4 + Math.sin(share * 61))
  const spots: Spot[] = []
  for (let i = 0; i < POINTS; i += straight ? POINTS - 1 : 1) {
    const [a, b] = [placed(sheet, onSheet.points[i]), placed(view, inHouse.points[i])]
    spots.push(spot([mix(a[0], b[0], there), mix(a[1], b[1], there) + lift, mix(a[2], b[2], there) + nearer]))
  }
  line(spots, mix(onSheet.weight, inHouse.weight, there), mix(onSheet.tone, inHouse.tone, there), { curved: !straight })
}

function drawSheet(paint: Painter, sheet: number, time: number, pose: Pose, fade: number): void {
  const outline = corners(sheets[sheet]).map((at) => paint.spot(placed(pose, at)))
  paint.fill(outline, fade)
  paint.line([...outline, outline[0], outline[1]], 1.3, fade)
  for (const line of linesOfSheet[sheet]) {
    if (!line.again && apart(sheet, time) === 1 && built(line.share, time) === 0) drawStroke(paint, line.onSheet, pose)
  }
}

function drawHouse(paint: Painter, time: number, poses: readonly Pose[], shape: Shape): void {
  const [first, last] = [time < 0.85 ? firstView(time, shape) : undefined, time > 5.9 ? houseView(time, shape) : undefined]
  const view = first ?? last
  if (!view) return
  house.forEach(({ faces }, at) => {
    const share = at / house.length
    const presence = last ? solid(share, time) : Math.min(...linesOfPart[at].map((line) => (apart(line.sheet, time) > 0 ? 1 - 4 * apart(line.sheet, time) : 2 * drawn(line.share, time) - 1)))
    for (const { corners: outline, shade } of faces) {
      const spots = outline.map((corner) => paint.spot(placed(view, corner)))
      paint.fill(spots, presence)
      if (last) paint.fill(spots, shade * presence, 'ink')
    }
    for (const line of linesOfPart[at]) {
      const there = first ? 1 - apart(line.sheet, time) : built(line.share, time)
      if (there === 0) continue
      if (there < 1) drawFlying(paint, line, poses[line.sheet], view, there)
      else drawStroke(paint, line.inHouse, view, first ? drawn(line.share, time) : 1)
    }
  })
}

function drawFindings(paint: Painter, time: number, plan: Pose): void {
  if (time < 5.28 || time > 6.1) return
  const fade = 1 - eased(time, 5.99, 6.08)
  const swept = sweptTo(time)
  for (const [x, z] of CHECKED) {
    const reached = clamp((swept - x) / 1.6)
    const [cx, cy] = onPlan(x, z)
    const size = 0.055
    const path: Vec[] = [[cx - size, cy, 0], [cx - size * 0.25, cy - size * 0.75, 0], [cx + size * 1.1, cy + size, 0]]
    paint.line(path.map((at) => paint.spot(placed(plan, at))), 2, reached * fade)
  }
  const ring = part(markRing, eased(time, 5.46, 5.58)).map((at) => paint.spot(placed(plan, at)))
  paint.line(ring, 2.2, fade, { colour: 'mark', curved: true })
  for (const run of deviation) paint.line(run.map((at) => paint.spot(placed(plan, at))), 1.8, eased(time, 5.54, 5.62) * fade, { colour: 'mark' })
}

function drawThread(paint: Painter, time: number, shape: Shape): { depth: number; draw: () => void }[] {
  const run = thread(time, shape)
  if (!run) return []
  const fade = run.tone * (1 - eased(time, 6, 6.1))
  const count = Math.floor((run.points.length - 1) * run.shown)
  const chunks: { depth: number; draw: () => void }[] = []
  for (let from = 0; from < count; from += CHUNK) {
    const points = run.points.slice(from, Math.min(count, from + CHUNK) + 1)
    chunks.push({ depth: points[points.length >> 1][2] + (time >= LAID_DOWN ? 100 : 0), draw: () => paint.line(points.map(paint.spot), 1.5, fade) })
  }
  if (run.searching && run.shown > 0 && run.shown < 1) {
    const head = run.points[count]
    chunks.push({ depth: head[2] + 0.1, draw: () => paint.dot(paint.spot(head), 5.5, 1) })
  }
  return chunks
}

function drawLinks(paint: Painter, time: number, shape: Shape): void {
  const fade = 1 - eased(time, 6, 6.1)
  links(time, shape).forEach((link, i) => {
    if (link.shown <= 0) return
    const steps = 28
    const reach = Math.max(2, Math.ceil(steps * link.shown))
    paint.line(Array.from({ length: reach + 1 }, (_, step) => paint.spot(linkPoint(link, Math.min(link.shown, step / steps)))), 1.3, fade)
    paint.dot(paint.spot(link.node), 6 * during(link.shown, 0.9, 1), fade, true)
    const along = (time * 2.2 + i * 0.27) % 1
    if (!link.upright) paint.dot(paint.spot(linkPoint(link, along)), 3, during(link.shown, 0.85, 1) * clamp(Math.min(along, 1 - along) * 12))
  })
}

type LabelKind = 'name' | 'place' | 'stack' | 'role' | 'step'
interface Label {
  element: HTMLElement
  kind: LabelKind
  index: number
}

function placeLabel({ element, kind, index }: Label, time: number, { spot }: Painter, poses: readonly Pose[], shape: Shape, wide: number): readonly Spot[] | undefined {
  const put = ([x, y]: Spot, shown: boolean): void => {
    element.classList.toggle('is-shown', shown)
    element.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`
  }
  if (kind === 'name' || kind === 'place') {
    const outline = corners(sheets[index]).map((at) => spot(placed(poses[index], at)))
    const [xs, ys] = [outline.map(([x]) => x), outline.map(([, y]) => y)]
    const shown = kind === 'name' ? time > 0.5 + index * 0.045 && time < 0.96 : time > 1.26 + index * 0.02 && time < 2.94
    put([(Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...ys) + 10], shown)
    return undefined
  }
  if (kind === 'stack') {
    const sheet = sheets[index]
    const corner = spot(placed(poses[index], [sheet.wide / 2, sheet.high / 2, 0]))
    const column = spot([shape.tall ? 1.05 : 2.15, 0, 0])[0]
    const shown = time > 3.4 && time < 3.96
    put([column + 8, corner[1]], shown)
    return time > 3.3 && time < 4.05 ? [[corner[0] + 4, corner[1]], [mix(corner[0] + 4, column, eased(time, 3.32, 3.46) * (1 - eased(time, 3.94, 4.04))), corner[1]]] : undefined
  }
  if (kind === 'role') {
    const link = links(time, shape)[index]
    if (link && !link.upright) {
      const [x, y] = spot(link.node)
      element.style.maxWidth = `${wide - x - 20}px`
      put([x + 16, y], time > 4.42 + index * 0.05 && time < 4.95)
    } else element.classList.remove('is-shown')
    return undefined
  }
  const plan = poses[0]
  const upTo = time < 6.02
  if (index === 0) put(spot(placed(plan, [-sheets[0].wide / 2, -sheets[0].high / 2, 0])), time > 5.2 && upTo)
  if (index === 1) put(spot(placed(plan, [sheets[0].wide / 2, sheets[0].high / 2, 0])), time > 5.36 && upTo)
  if (index === 2) {
    const [x, y] = spot(placed(plan, [onPlan(MARK.x + MARK.reach, 0)[0], onPlan(0, MARK.z)[1], 0]))
    element.style.maxWidth = `${wide - x - 4}px`
    put([x, y], time > 5.56 && upTo)
  }
  if (index === 3) {
    const nodes = links(clamp(time, INFORMING + 0.01, 6.1), shape)
    put(spot([(nodes[0].node[0] + nodes[3].node[0]) / 2, nodes[0].node[1], 0]), time > 5.74 && upTo)
  }
  return undefined
}

export function tellKnowledgeStory(root: HTMLElement): void {
  const stage = root.querySelector<HTMLElement>('[data-stage]')
  const canvas = root.querySelector('canvas')
  const pen = canvas?.getContext('2d')
  const sentences = root.querySelector<HTMLElement>('[data-captions]')
  if (!stage || !canvas || !pen || !sentences) return
  const captions = [...root.querySelectorAll<HTMLElement>('[data-caption]')]
  const labels = [...root.querySelectorAll<HTMLElement>('[data-label]')].map(
    (element): Label => ({ element, kind: element.dataset.label as LabelKind, index: Number(element.dataset.index) }),
  )
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const wideStage = matchMedia('(min-width: 1024px), (min-aspect-ratio: 4/3)')
  let now = BEFORE
  let last = 0
  let frame = 0
  let near = false
  let wideBefore = stage.clientWidth
  let reached = BEFORE

  const goal = (): number => {
    const pinnedAt = Number.parseFloat(getComputedStyle(stage).top)
    const beat = (root.clientHeight - stage.clientHeight) / LENGTH
    const scrolled = (): number => pinnedAt - root.getBoundingClientRect().top
    if (stage.clientWidth !== wideBefore) {
      wideBefore = stage.clientWidth
      if (reached > 0 && reached < LAST) scrollBy({ top: scrolledAt(reached) * beat - scrolled(), behavior: 'instant' })
    }
    const time = timeAt(scrolled() / beat)
    reached = time
    return still.matches ? RESTS[Math.round(clamp(Math.floor(time), 0, LAST - 1))] : time
  }

  const draw = (): void => {
    const [wide, high] = [canvas.clientWidth, canvas.clientHeight]
    if (!wide || !high) return
    const dots = Math.min(2, devicePixelRatio)
    if (canvas.width !== Math.round(wide * dots) || canvas.height !== Math.round(high * dots)) {
      canvas.width = Math.round(wide * dots)
      canvas.height = Math.round(high * dots)
    }
    const style = getComputedStyle(canvas)
    const [ink, paper, mark] = ['--ink', '--surface', '--markup'].map((name) => style.getPropertyValue(name))
    const shape: Shape = { tall: !wideStage.matches }
    const top = shape.tall ? sentences.getBoundingClientRect().bottom - canvas.getBoundingClientRect().top + BELOW_TEXT : 0
    const view: Frame = shape.tall
      ? { x: wide / 2, y: top + (high - top - 30) / 2, unit: Math.min(wide / 7.3, (high - top) / 9.8) }
      : { x: wide * 0.675, y: high / 2 - 8, unit: Math.min((wide * 0.62) / 10, (high - 24) / 8.4) }
    pen.setTransform(dots, 0, 0, dots, 0, 0)
    pen.clearRect(0, 0, wide, high)
    pen.lineJoin = 'round'
    pen.lineCap = 'round'
    const paint = painter(pen, view, { ink, paper, mark })

    const poses = sheets.map((_, sheet) => sheetPose(sheet, now, shape))
    const gone = eased(now, 6.05, 6.4)
    const layers = sheets.map((_, sheet) => ({
      depth: poses[sheet].at[2],
      draw: () => drawSheet(paint, sheet, now, poses[sheet], clamp(apart(sheet, now) * 2 - 1) * (sheet === 0 ? 1 : 1 - gone)),
    }))
    for (const { draw: drawLayer } of [...layers, ...drawThread(paint, now, shape)].sort((a, b) => a.depth - b.depth)) drawLayer()
    drawFindings(paint, now, poses[0])
    drawLinks(paint, now, shape)
    drawHouse(paint, now, poses, shape)
    for (const label of labels) {
      const leader = placeLabel(label, now, paint, poses, shape, wide)
      if (leader) paint.line(leader, 1, 0.55)
    }
    pen.globalAlpha = 1
    const told = clamp(Math.floor(now), 0, LAST - 1)
    captions.forEach((caption, i) => {
      caption.classList.toggle('is-shown', i === told)
      caption.classList.toggle('is-past', i < told)
    })
    root.style.setProperty('--told', String(clamp(now / LAST)))
  }

  const step = (time: number): void => {
    const aim = goal()
    const passed = Math.min(50, time - last)
    last = time
    const far = Math.abs(aim - now)
    now = still.matches || far > 1.5 || far < SETTLED ? aim : now + (aim - now) * (1 - Math.exp(-passed / FOLLOW_MS))
    draw()
    frame = now === aim ? 0 : requestAnimationFrame(step)
  }
  const go = (): void => {
    if (frame || !near) return
    last = performance.now()
    frame = requestAnimationFrame(step)
  }

  new IntersectionObserver(([entry]) => {
    near = entry.isIntersecting
    go()
  }, { rootMargin: '10%' }).observe(root)
  new ResizeObserver(go).observe(canvas)
  still.addEventListener('change', go)
  addEventListener('scroll', go, { passive: true })
  root.classList.add('is-told')
}
