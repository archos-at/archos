import { eachSegment } from '../lib/contours'
import { HEIGHT, landscape, LEVELS, raise, WIDTH } from '../lib/memory-landscape'

const RISE = 0.8
const REACH = 92
const FOLLOW_MS = 110
const SETTLE_MS = 260
const SETTLED = 0.002

export function watchLandscape(figure: HTMLElement): void {
  const alive = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
  const still = figure.querySelector('svg')
  const canvas = figure.querySelector('canvas')
  const pen = canvas?.getContext('2d')
  if (!still || !canvas || !pen) return

  const ground = landscape()
  const raised = new Float32Array(ground.values.length)
  const hill = { x: 0, y: 0, rise: 0, reach: REACH }
  const goal = { x: 0, y: 0, rise: 0 }
  let last = 0
  let frame = 0

  const draw = (): void => {
    const [wide, high] = [figure.clientWidth, figure.clientHeight]
    const dots = Math.min(2, devicePixelRatio)
    if (canvas.width !== Math.round(wide * dots) || canvas.height !== Math.round(high * dots)) {
      canvas.width = Math.round(wide * dots)
      canvas.height = Math.round(high * dots)
    }
    const scale = Math.max(wide / WIDTH, high / HEIGHT)
    const [left, top] = [(wide - WIDTH * scale) / 2, (high - HEIGHT * scale) / 2]
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.clearRect(0, 0, canvas.width, canvas.height)
    pen.setTransform(scale * dots, 0, 0, scale * dots, left * dots, top * dots)
    pen.strokeStyle = getComputedStyle(figure).color
    pen.lineCap = 'round'
    const relief = raise(ground, hill, raised)
    LEVELS.forEach((level, i) => {
      pen.lineWidth = (i % 5 === 0 ? 1.75 : 1) / scale
      pen.beginPath()
      eachSegment(relief, level, (ax, ay, bx, by) => {
        pen.moveTo(ax, ay)
        pen.lineTo(bx, by)
      })
      pen.stroke()
    })
  }

  const step = (now: number): void => {
    const passed = Math.min(50, now - last)
    last = now
    const follow = 1 - Math.exp(-passed / FOLLOW_MS)
    hill.x += (goal.x - hill.x) * follow
    hill.y += (goal.y - hill.y) * follow
    hill.rise += (goal.rise - hill.rise) * (1 - Math.exp(-passed / SETTLE_MS))
    const resting = Math.abs(goal.rise - hill.rise) < SETTLED && Math.hypot(goal.x - hill.x, goal.y - hill.y) < 0.3
    if (resting) Object.assign(hill, goal)
    draw()
    const flat = hill.rise === 0
    canvas.hidden = flat
    still.style.visibility = flat ? '' : 'hidden'
    frame = resting ? 0 : requestAnimationFrame(step)
  }

  const go = (): void => {
    if (frame) return
    last = performance.now()
    frame = requestAnimationFrame(step)
  }

  figure.addEventListener('pointermove', (event) => {
    if (!alive.matches || event.pointerType !== 'mouse') return
    const box = figure.getBoundingClientRect()
    const scale = Math.max(box.width / WIDTH, box.height / HEIGHT)
    goal.x = (event.clientX - box.left - box.width / 2) / scale + WIDTH / 2
    goal.y = (event.clientY - box.top - box.height / 2) / scale + HEIGHT / 2
    if (hill.rise < SETTLED) Object.assign(hill, { x: goal.x, y: goal.y })
    goal.rise = RISE
    go()
  })
  figure.addEventListener('pointerleave', () => {
    goal.rise = 0
    if (hill.rise > 0) go()
  })
  alive.addEventListener('change', () => {
    if (alive.matches) return
    cancelAnimationFrame(frame)
    frame = 0
    goal.rise = 0
    hill.rise = 0
    canvas.hidden = true
    still.style.visibility = ''
  })
  new ResizeObserver(() => { if (!canvas.hidden) go() }).observe(figure)
}
