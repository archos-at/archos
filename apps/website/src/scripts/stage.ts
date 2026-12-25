import type { Building, Colours, Extras, FloorLine, Pen, Pose } from '../lib/building/drawing'
import { drawingOf, projection } from '../lib/building/drawing'
import { canvasPen, COLOUR_TOKENS } from '../lib/building/pens'
import type { Vec3 } from '../lib/building/solids'

const still = matchMedia('(prefers-reduced-motion: reduce)')
const hovers = matchMedia('(hover: hover) and (pointer: fine)')

const LEAN_MS = 220
/** This close to a plan, the building stops leaning: a plan lies square. */
const SQUARE_FROM = 30
const EDGE_FADE = 48
const TURN_DEGREES = 0.28
/** A visual wider or higher than its drawing by more than this has words there, which the drawing stays clear of. */
const WORDS_FROM = 72
const LONGEST_FRAME_MS = 64

type Ease = (share: number) => number
export const settle: Ease = (t) => 1 - (1 - t) ** 4
export const draft: Ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

interface Tween {
  begun: number
  lasts: number
  step: (share: number) => void
  done: () => void
}

export interface Look {
  /** Where a point of the building is, in pixels from the top left of the visual. */
  at: (point: Vec3, level?: number) => readonly [x: number, y: number]
  pen: Pen
  colours: Colours
  metre: number
  /** Where the drawing begins, beside the words. */
  left: number
}

export interface StageOptions {
  building: Building
  pose: Pose
  /** The width and height the poster was drawn at, so the canvas takes its place exactly. */
  poster: { width: number; height: number }
  /** How far the building leans towards the pointer, in degrees. */
  lean?: number
  /** Whether a drag turns the building. */
  turns?: boolean
  /** Draws over the building and places the labels, on every frame. */
  over?: (look: Look) => void
}

export interface Stage {
  readonly pose: Pose
  readonly lifted: Map<string, number>
  readonly marked: Map<string, number>
  floorLines: readonly FloorLine[]
  redraw: () => void
  tween: (lasts: number, step: (share: number) => void, ease?: Ease) => Promise<void>
  move: (to: Partial<Pose>, lasts: number, ease?: Ease) => Promise<void>
  wait: (lasts: number) => Promise<void>
  /** Runs a story once the visual is in view. Whoever takes part ends it with `takeOver`. */
  play: (story: () => Promise<void>) => void
  takeOver: () => void
  pause: () => void
  resume: () => void
  /** Told whenever the story starts, stands still or ends. */
  onState: (tell: (state: 'playing' | 'paused' | 'ended') => void) => void
}

const between = (from: number, to: number, share: number): number => from + (to - from) * share

export function mountStage(root: HTMLElement, { building, pose: first, poster, lean = 0, turns = false, over }: StageOptions): Stage | null {
  const canvas = root.querySelector('canvas')
  const frame = root.querySelector<HTMLElement>('[data-frame]')
  const pen2d = canvas?.getContext('2d')
  if (!canvas || !frame || !pen2d) return null
  const context: CanvasRenderingContext2D = pen2d
  const { draw, heightAt } = drawingOf(building)

  const style = getComputedStyle(root)
  const colours = Object.fromEntries(
    Object.entries(COLOUR_TOKENS).map(([name, token]) => [name, style.getPropertyValue(token).trim()]),
  ) as unknown as Colours
  colours.ground = style.backgroundColor

  const pose: Pose = { ...first }
  const lifted = new Map<string, number>()
  const marked = new Map<string, number>()
  const leaning = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 }
  let tweens: Tween[] = []
  let clock = 0
  let last = 0
  let asked = 0
  let paused = false
  let playing = false
  let story = 0
  let visible = false
  let tell: (state: 'playing' | 'paused' | 'ended') => void = () => undefined

  const paint = (): void => {
    const [wide, high] = [root.clientWidth, root.clientHeight]
    const dots = Math.min(2, devicePixelRatio)
    const [w, h] = [Math.round(wide * dots), Math.round(high * dots)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    const shrink = Math.min(frame.clientWidth / poster.width, frame.clientHeight / poster.height)
    const [middleX, middleY] = [frame.offsetLeft + frame.clientWidth / 2, frame.offsetTop + frame.clientHeight / 2]
    const leans = Math.min(1, (90 - pose.pitch) / SQUARE_FROM)
    const seen: Pose = { ...pose, yaw: pose.yaw + leaning.yaw * leans, pitch: Math.min(90, Math.max(0, pose.pitch + leaning.pitch * leans)) }
    const metre = (poster.width * shrink) / seen.across
    context.setTransform(dots, 0, 0, dots, 0, 0)
    context.globalAlpha = 1
    context.clearRect(0, 0, wide, high)
    context.lineJoin = 'round'
    context.lineCap = 'butt'
    const [left, bottom] = [frame.offsetLeft, frame.offsetTop + frame.clientHeight]
    context.save()
    context.beginPath()
    context.rect(left > WORDS_FROM ? left : 0, frame.offsetTop, wide, (high - bottom > WORDS_FROM ? bottom : high) - frame.offsetTop)
    context.clip()
    const extras: Extras = { floorLines: stage.floorLines, lifted, marked }
    draw(canvasPen(context, metre, middleX, middleY), seen, colours, metre, extras)
    if (left > WORDS_FROM) {
      const fade = context.createLinearGradient(left, 0, left + EDGE_FADE, 0)
      fade.addColorStop(0, 'black')
      fade.addColorStop(1, 'transparent')
      context.globalAlpha = 1
      context.globalCompositeOperation = 'destination-out'
      context.fillStyle = fade
      context.fillRect(left, 0, EDGE_FADE, high)
      context.globalCompositeOperation = 'source-over'
    }
    const flat = projection(seen)
    over?.({
      at: ([x, y, z], level = 0) => {
        const [px, py] = flat([x, y, heightAt(z, level, seen)])
        return [middleX + px * metre, middleY + py * metre]
      },
      pen: canvasPen(context, 1, 0, 0),
      colours,
      metre,
      left,
    })
    context.restore()
    root.dataset.drawn = ''
  }

  const step = (now: number): void => {
    asked = 0
    const passed = Math.min(LONGEST_FRAME_MS, now - last)
    last = now
    if (!paused) clock += passed
    for (const tween of paused ? [] : [...tweens]) {
      const share = Math.min(1, (clock - tween.begun) / tween.lasts)
      if (share < 0) continue
      tween.step(share)
      if (share < 1) continue
      tweens = tweens.filter((other) => other !== tween)
      tween.done()
    }
    const follow = 1 - Math.exp(-passed / LEAN_MS)
    leaning.yaw += (leaning.toYaw - leaning.yaw) * follow
    leaning.pitch += (leaning.toPitch - leaning.pitch) * follow
    const swaying = Math.hypot(leaning.toYaw - leaning.yaw, leaning.toPitch - leaning.pitch) > 0.01
    paint()
    if (swaying || (tweens.length > 0 && !paused)) ask()
  }

  function ask(): void {
    if (asked || !visible) return
    asked = requestAnimationFrame(step)
  }
  const wake = (): void => {
    if (!asked) last = performance.now()
    ask()
  }

  const tween: Stage['tween'] = (lasts, move, ease = draft) => {
    if (still.matches || lasts <= 0) {
      move(1)
      wake()
      return Promise.resolve()
    }
    return new Promise((done) => {
      tweens.push({ begun: clock, lasts, step: (share) => move(ease(share)), done })
      wake()
    })
  }

  const stop = (): void => {
    story += 1
    tweens = []
    paused = false
  }

  const stage: Stage = {
    pose,
    lifted,
    marked,
    floorLines: [],
    redraw: wake,
    tween,
    move: (to, lasts, ease) => {
      const from = { ...pose }
      const keys = Object.keys(to) as (keyof Pose)[]
      return tween(lasts, (share) => {
        for (const key of keys) {
          pose[key] = key === 'across' ? from.across * (to.across! / from.across) ** share : between(from[key], to[key]!, share)
        }
      }, ease)
    },
    wait: (lasts) => tween(lasts, () => undefined),
    play: (tale) => {
      stop()
      const mine = story
      playing = true
      tell(still.matches ? 'ended' : 'playing')
      void tale().then(() => {
        if (mine !== story) return
        playing = false
        tell('ended')
      })
    },
    takeOver: () => {
      stop()
      playing = false
      tell('ended')
    },
    pause: () => {
      if (!playing) return
      paused = true
      tell('paused')
    },
    resume: () => {
      paused = false
      tell('playing')
      wake()
    },
    onState: (listener) => void (tell = listener),
  }

  if (lean > 0) {
    root.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || !hovers.matches || still.matches) return
      const box = root.getBoundingClientRect()
      leaning.toYaw = ((event.clientX - box.left) / box.width - 0.5) * -2 * lean
      leaning.toPitch = ((event.clientY - box.top) / box.height - 0.5) * -1.2 * lean
      wake()
    })
    root.addEventListener('pointerleave', () => {
      leaning.toYaw = 0
      leaning.toPitch = 0
      wake()
    })
  }

  if (turns) {
    canvas.dataset.turns = ''
    let held: { x: number; y: number; yaw: number; pitch: number } | null = null
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      held = { x: event.clientX, y: event.clientY, yaw: pose.yaw, pitch: pose.pitch }
      canvas.setPointerCapture(event.pointerId)
    })
    canvas.addEventListener('pointermove', (event) => {
      if (!held) return
      const [dx, dy] = [event.clientX - held.x, event.clientY - held.y]
      if (playing && Math.hypot(dx, dy) > 4) root.dispatchEvent(new CustomEvent('visual:taken'))
      pose.yaw = held.yaw - dx * TURN_DEGREES
      if (event.pointerType === 'mouse') pose.pitch = Math.min(90, Math.max(12, held.pitch + dy * TURN_DEGREES))
      wake()
    })
    for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, () => (held = null))
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) wake()
  }).observe(root)
  new ResizeObserver(() => {
    if (visible) wake()
  }).observe(root)
  return stage
}

/** Calls back once, when a good part of the visual is on the screen. */
export function whenSeen(root: HTMLElement, then: () => void, share = 0.45): void {
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return
    seen.disconnect()
    then()
  }, { threshold: share })
  seen.observe(root)
}

export function place(element: HTMLElement | null | undefined, [x, y]: readonly [number, number]): void {
  if (element) element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
}

/** Writes a text letter by letter. All of it stands there from the start, so nothing moves and a screen reader reads it whole. */
export function typeOut(stage: Stage, element: HTMLElement, lasts: number): Promise<void> {
  const text = element.dataset.text ?? element.textContent ?? ''
  element.dataset.text = text
  const shown = document.createElement('span')
  const waiting = document.createElement('span')
  waiting.style.opacity = '0'
  element.replaceChildren(shown, waiting)
  element.classList.add('is-in')
  return stage.tween(lasts, (share) => {
    const letters = Math.round(text.length * share)
    shown.textContent = text.slice(0, letters)
    waiting.textContent = text.slice(letters)
  }, (share) => share)
}

export const arrive = (...elements: (Element | null | undefined)[]): void => elements.forEach((element) => element?.classList.add('is-in'))
export const leave = (...elements: (Element | null | undefined)[]): void => elements.forEach((element) => element?.classList.remove('is-in'))

/** The button that holds the story, lets it go on, and plays it again. */
export function wireStoryButton(root: HTMLElement, stage: Stage, replay: () => void): void {
  const button = root.querySelector<HTMLButtonElement>('[data-story]')
  if (!button) return
  let now: 'playing' | 'paused' | 'ended' = 'ended'
  const show = (state: typeof now): void => {
    now = state
    button.dataset.story = state
    button.ariaLabel = (state === 'playing' ? button.dataset.pause : state === 'paused' ? button.dataset.resume : button.dataset.replay) ?? null
  }
  stage.onState(show)
  button.addEventListener('click', () => {
    if (now === 'playing') stage.pause()
    else if (now === 'paused') stage.resume()
    else replay()
  })
  button.hidden = still.matches
}
