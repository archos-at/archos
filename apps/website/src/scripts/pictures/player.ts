import { CROPS, PICTURES, type Crop, type PictureName } from '../../lib/pictures'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const LONGEST_FRAME_MS = 64
const IDLE_MS = 12_000
const WORD_MS = 55
const FIRST_LOOK_MS = 1400
const PLAYS_FROM_SHARE = 0.5
const OPENS_FINISHED_FROM_SHARE = 0.35

class Interrupted extends Error {}

export interface Player {
  readonly scene: HTMLElement
  readonly crop: Crop
  readonly still: boolean
  one: <T extends HTMLElement = HTMLElement>(selector: string) => T
  all: <T extends HTMLElement = HTMLElement>(selector: string) => T[]
  wait: (ms: number) => Promise<void>
  tween: (ms: number, step: (share: number) => void) => Promise<void>
  speak: (into: HTMLElement, text: string) => Promise<void>
}

export interface Scene {
  lookMs?: number
  finish: () => void
  /** The first frame of the story, set while nobody sees the picture. */
  reset: () => void
  /** From there to everything there is to see, told once each time the picture comes into view. */
  story: () => Promise<void>
  /** Shows more without taking anything away, and ends where it began. */
  tour: () => Promise<void>
}

const words = (text: string): HTMLSpanElement[] =>
  text.split(/(?<= )/).map((word) => Object.assign(document.createElement('span'), { className: 'word', textContent: word }))

export const say = (into: HTMLElement, text: string): void => {
  into.textContent = text
}

export const toggle = (element: Element, on: boolean): void => {
  element.toggleAttribute('data-on', on)
}

type Direct = (player: Player, takePart: () => void) => Scene

export interface Directors {
  desk: () => Promise<Direct>
  phone: () => Promise<Direct>
}

const rowScrollingSideways = (root: HTMLElement): HTMLElement => {
  for (let around = root.parentElement; around && around !== document.body; around = around.parentElement) {
    if (around.scrollWidth > around.clientWidth && getComputedStyle(around).overflowX === 'auto') return around
  }
  return root
}

export function mountPicture(root: HTMLElement, directors: Directors): void {
  const name = root.dataset.picture as PictureName
  if (!(name in PICTURES)) return

  let stop: () => void = () => undefined
  const build = async (crop: Crop): Promise<void> => {
    const kind = crop === 'narrow' ? 'phone' : 'desk'
    const direct = await directors[kind]()
    const template = root.querySelector<HTMLTemplateElement>(`template[data-${kind}]`)
    if (!template || !matchMedia(CROPS[crop]).matches) return
    stop()
    stop = play(root, template, name, crop, direct)
  }
  const near = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return
    near.disconnect()
    for (const [crop, media] of Object.entries(CROPS) as [Crop, string][]) {
      const query = matchMedia(media)
      query.addEventListener('change', () => query.matches && void build(crop))
      if (query.matches) void build(crop)
    }
  }, { rootMargin: '300px' })
  near.observe(rowScrollingSideways(root))
}

function play(
  root: HTMLElement,
  template: HTMLTemplateElement,
  name: PictureName,
  crop: Crop,
  direct: Direct,
): () => void {
  const scene = document.createElement('div')
  scene.className = 'picture-scene'
  scene.dataset.crop = crop
  scene.append(template.content.cloneNode(true))
  const [width, height] = PICTURES[name][crop]
  Object.assign(scene.style, { width: `${width}px`, height: `${height}px` })
  const fit = (): void => scene.style.setProperty('scale', String(root.clientWidth / width))
  const resized = new ResizeObserver(fit)

  const ended = new AbortController()
  const { signal } = ended
  let run = 0
  let seen = false
  let openedFinished = false
  let held = false
  let idle = 0
  let visited = false

  const ticks = (step: (elapsed: number) => boolean): Promise<void> => {
    const mine = run
    return new Promise((done, fail) => {
      let last = performance.now()
      const frame = (now: number): void => {
        if (mine !== run || signal.aborted) return fail(new Interrupted())
        const elapsed = seen && !held ? Math.min(now - last, LONGEST_FRAME_MS) : 0
        last = now
        if (step(elapsed)) done()
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  }
  const wait = (ms: number): Promise<void> => {
    let left = ms
    return ticks((elapsed) => (left -= elapsed) <= 0)
  }
  const player: Player = {
    scene,
    crop,
    still: reduced.matches,
    one: <T extends HTMLElement>(selector: string) => {
      const found = scene.querySelector<T>(selector)
      if (!found) throw new Error(`The picture ${name} has no ${selector}`)
      return found
    },
    all: <T extends HTMLElement>(selector: string) => [...scene.querySelectorAll<T>(selector)],
    wait,
    tween: (ms, step) => {
      let spent = 0
      return ticks((elapsed) => {
        spent += elapsed
        step(Math.min(1, spent / ms))
        return spent >= ms
      })
    },
    speak: async (into, text) => {
      const spoken = words(text)
      into.replaceChildren(...spoken)
      for (const word of spoken) {
        await wait(WORD_MS)
        toggle(word, true)
      }
    },
  }

  const tell = async (fromStart: boolean): Promise<void> => {
    run += 1
    try {
      if (fromStart) {
        parts.reset()
        await parts.story()
      }
      for (;;) {
        await wait(parts.lookMs ?? FIRST_LOOK_MS)
        await parts.tour()
      }
    } catch (error) {
      if (!(error instanceof Interrupted)) throw error
    }
  }
  const takePart = (): void => {
    run += 1
    visited = true
    parts.finish()
    clearTimeout(idle)
    if (!player.still) idle = window.setTimeout(function rest() {
      if (held || scene.contains(document.activeElement)) idle = window.setTimeout(rest, IDLE_MS)
      else {
        visited = false
        void tell(false)
      }
    }, IDLE_MS)
  }

  const hold = root.querySelector<HTMLButtonElement>('[data-hold]')
  const parts = direct(player, takePart)
  root.append(scene)
  fit()
  scene.dataset.instant = ''
  parts.reset()
  parts.finish()
  void scene.offsetWidth
  delete scene.dataset.instant
  resized.observe(root)
  const inView = new IntersectionObserver(([entry]) => {
    seen = (entry?.intersectionRatio ?? 0) >= (openedFinished ? OPENS_FINISHED_FROM_SHARE : PLAYS_FROM_SHARE)
  }, { threshold: [OPENS_FINISHED_FROM_SHARE, PLAYS_FROM_SHARE] })
  inView.observe(root)
  let begun = false
  const passing = new IntersectionObserver(([entry]) => {
    if (held || visited || (begun && entry?.isIntersecting)) return
    begun = true
    openedFinished = (entry?.intersectionRatio ?? 0) >= OPENS_FINISHED_FROM_SHARE
    seen ||= openedFinished
    void tell(!openedFinished)
  })

  void Promise.all(player.all<HTMLImageElement>('img').map((image) => image.decode().catch(() => undefined))).then(() => {
    if (signal.aborted) return
    root.dataset.live = ''
    if (player.still) return
    if (hold) {
      hold.hidden = false
      hold.addEventListener('click', () => {
        held = !held
        root.toggleAttribute('data-held', held)
        hold.setAttribute('aria-label', (held ? hold.dataset.resume : hold.dataset.pause) ?? '')
      }, { signal })
    }
    passing.observe(root)
  })

  return () => {
    ended.abort()
    clearTimeout(idle)
    inView.disconnect()
    passing.disconnect()
    resized.disconnect()
    scene.remove()
  }
}
