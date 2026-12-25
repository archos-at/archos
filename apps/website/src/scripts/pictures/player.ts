import { CROPS, PICTURES, type Crop, type PictureName } from '../../lib/pictures'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const LONGEST_FRAME_MS = 64
const IDLE_MS = 12_000
const WORD_MS = 55
const FIRST_LOOK_MS = 1400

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
  /** Everything there is to see: the still picture under the scene, and what a visitor who takes part stands in. */
  finish: () => void
  /** The way from there to the first frame of the story, one thing at a time. */
  leave: () => Promise<void>
  reset: () => void
  story: () => Promise<void>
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

/** A phone has a picture of its own, composed for it; every wider screen shares one. */
export interface Directors {
  desk: () => Promise<Direct>
  phone: () => Promise<Direct>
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
  near.observe(root)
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
  let held = false
  let idle = 0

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

  const tell = async (): Promise<void> => {
    run += 1
    try {
      for (;;) {
        await wait(parts.lookMs ?? FIRST_LOOK_MS)
        await parts.leave()
        parts.reset()
        await parts.story()
      }
    } catch (error) {
      if (!(error instanceof Interrupted)) throw error
    }
  }
  const takePart = (): void => {
    run += 1
    parts.finish()
    clearTimeout(idle)
    if (!player.still) idle = window.setTimeout(function rest() {
      if (held || scene.contains(document.activeElement)) idle = window.setTimeout(rest, IDLE_MS)
      else void tell()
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
    seen = Boolean(entry?.isIntersecting)
  }, { threshold: 0.35 })
  inView.observe(root)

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
    void tell()
  })

  return () => {
    ended.abort()
    clearTimeout(idle)
    inView.disconnect()
    resized.disconnect()
    scene.remove()
  }
}
