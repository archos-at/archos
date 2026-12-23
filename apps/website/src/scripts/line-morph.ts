import { HEIGHT, LINES, POINTS, scenes, WIDTH, type Scene } from '../lib/line-scenes'

const MORPH_MS = 1150
const STAGGER = 0.4
const PEN = 1.15

const inOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2)
const copyOf = ({ xy, marked, weight, cover }: Scene): Scene => ({ xy: xy.slice(), marked: marked.slice(), weight: weight.slice(), cover })

export function lineMorph(canvas: HTMLCanvasElement): { show: (index: number, instantly: boolean) => void } | undefined {
  const pen = canvas.getContext('2d')
  if (!pen) return undefined
  let from = copyOf(scenes[scenes.length - 1])
  let goal: Scene = from
  const now = copyOf(from)
  let began = 0
  let frame = 0

  const blend = (progress: number): void => {
    for (let line = 0; line < LINES; line += 1) {
      const t = inOut(Math.min(1, Math.max(0, progress * (1 + STAGGER) - (STAGGER * line) / LINES)))
      for (let at = line * POINTS; at < (line + 1) * POINTS; at += 1) {
        now.xy[at * 2] = from.xy[at * 2] + (goal.xy[at * 2] - from.xy[at * 2]) * t
        now.xy[at * 2 + 1] = from.xy[at * 2 + 1] + (goal.xy[at * 2 + 1] - from.xy[at * 2 + 1]) * t
        now.marked[at] = from.marked[at] + (goal.marked[at] - from.marked[at]) * t
      }
      now.weight[line] = from.weight[line] + (goal.weight[line] - from.weight[line]) * t
    }
    now.cover = from.cover * Math.max(0, 1 - progress * 3) + goal.cover * Math.max(0, progress * 3 - 2)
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
    const scale = Math.min(wide / WIDTH, high / HEIGHT)
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.clearRect(0, 0, canvas.width, canvas.height)
    pen.setTransform(scale * dots, 0, 0, scale * dots, ((wide - WIDTH * scale) / 2) * dots, ((high - HEIGHT * scale) / 2) * dots)
    pen.lineJoin = 'round'
    pen.lineCap = 'round'
    for (let line = 0; line < LINES; line += 1) {
      const start = line * POINTS
      pen.beginPath()
      pen.moveTo(now.xy[start * 2], now.xy[start * 2 + 1])
      for (let at = start + 1; at < start + POINTS; at += 1) pen.lineTo(now.xy[at * 2], now.xy[at * 2 + 1])
      if (now.cover > 0) {
        pen.globalAlpha = now.cover
        pen.fillStyle = style.getPropertyValue('--surface')
        pen.fill()
        pen.globalAlpha = 1
      }
      pen.strokeStyle = style.color
      pen.lineWidth = (now.weight[line] * PEN) / scale
      pen.stroke()
      pen.strokeStyle = style.getPropertyValue('--markup')
      pen.lineWidth = ((now.weight[line] + 0.5) * PEN) / scale
      for (let at = start; at < start + POINTS - 1; at += 1) {
        if (now.marked[at] < 0.03) continue
        pen.globalAlpha = now.marked[at]
        pen.beginPath()
        pen.moveTo(now.xy[at * 2], now.xy[at * 2 + 1])
        pen.lineTo(now.xy[at * 2 + 2], now.xy[at * 2 + 3])
        pen.stroke()
      }
      pen.globalAlpha = 1
    }
  }

  const step = (time: number): void => {
    const progress = Math.min(1, (time - began) / MORPH_MS)
    blend(progress)
    draw()
    frame = progress < 1 ? requestAnimationFrame(step) : 0
  }

  new ResizeObserver(draw).observe(canvas)
  return {
    show(index, instantly) {
      from = copyOf(now)
      goal = scenes[index]
      cancelAnimationFrame(frame)
      frame = 0
      if (instantly) {
        blend(1)
        draw()
        return
      }
      began = performance.now()
      frame = requestAnimationFrame(step)
    },
  }
}
