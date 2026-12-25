import { placesOf, type Spot } from './places'
import { say, toggle, type Player, type Scene } from './player'
import { pointerOf } from './pointer'

const ALL = 'all'
const [UPPER, LOWER, GROUND] = ['0', '1', '2']
const MARK = 0
const [NORTH, SOUTH, WEST] = [0, 2, 3]
const CHECK_MS = 850
/** The finished picture stands this much longer before the story starts, so that it can be read. */
const READ_MS = 1600
const TURN_MS = 160

const MODULE: Spot = { at: [1275.5, 298], left: true }
/** Beside the wall it names, never on it. */
const WALLS: readonly Spot[] = [
  { at: [1214, 252], left: true },
  { at: [1384, 200], left: true },
  { at: [1337, 452] },
  { at: [1106, 345], left: true },
]
const BELOW_WEST: Spot = { at: [1168, 492] }
const BESIDE_STOREYS: Spot = { at: [1214, 205] }

export function directModel(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween, crop } = player
  const { mark, move } = placesOf(player)
  const pointer = pointerOf(player)
  const [finding, walls, elements] = [one('[data-finding]'), one('[data-walls]'), one('[data-elements]')]
  const checks = all('[data-check]')
  const shapes = one('.model-shapes')
  const place = one(`[data-place="${MARK}"]`)
  const button = (kind: 'storey' | 'wall', of: string | number): HTMLElement => one(`[data-${kind}="${of}"]`)
  const every = Number(elements.dataset.elements)
  const home: Spot = crop === 'middle' ? { at: MODULE.at } : MODULE
  const beside = (index: number): Spot => {
    if (index === WEST && crop !== 'wide') return BELOW_WEST
    if (index === NORTH && crop === 'middle') return BESIDE_STOREYS
    return WALLS[index]
  }
  let found = false
  let settled = false

  const reveals = (shown: string): void => {
    for (const veil of all('[data-veil]')) toggle(veil, veil.dataset.veil === shown)
  }
  const choose = (shown: string): void => {
    for (const choice of all('[data-storey]')) choice.setAttribute('aria-pressed', String(choice.dataset.storey === shown))
  }
  const scan = (shown: string): void => {
    shapes.dataset.scan = ''
    reveals(shown)
    choose(shown)
  }
  const storey = (shown: string): void => {
    delete shapes.dataset.scan
    reveals(shown)
    choose(shown)
    mark(MARK, found && (shown === ALL || shown === UPPER))
  }
  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const finds = (on: boolean): void => {
    found = on
    toggle(finding, on)
    toggle(one('[data-marked]'), on)
    mark(MARK, on)
  }
  const read = (share: number): void => say(elements, Math.round(every * share).toLocaleString(elements.dataset.locale))
  const wall = (shown: number | null): void => {
    for (const shape of all('[data-wall-shape]')) toggle(shape, shape.dataset.wallShape === String(shown))
    for (const row of all('[data-wall]')) row.setAttribute('aria-pressed', String(row.dataset.wall === String(shown)))
    if (shown === null) move(MARK, home, walls.hasAttribute('data-on') ? finding.dataset.finding : undefined)
    else move(MARK, beside(shown), button('wall', shown).firstChild?.textContent ?? '')
  }
  const open = (on: boolean): void => {
    toggle(walls, on)
    finding.setAttribute('aria-expanded', String(on))
    for (const row of all('[data-wall]')) row.tabIndex = on ? 0 : -1
    wall(null)
  }
  /** The finding stands in one storey: whoever asks for it sees that storey again. */
  const uncover = (): void => {
    if (!one(`[data-place="${MARK}"] > .app-mark`).hasAttribute('data-on')) storey(ALL)
  }

  for (const choice of all('[data-storey]')) {
    choice.addEventListener('click', () => {
      takePart()
      const shown = choice.dataset.storey ?? ALL
      storey(shown)
      if (shown === LOWER || shown === GROUND) open(false)
    })
  }
  for (const opener of [finding, place]) {
    opener.addEventListener('click', () => {
      const was = walls.hasAttribute('data-on')
      takePart()
      uncover()
      open(!was)
    })
  }
  for (const row of all('[data-wall]')) {
    row.addEventListener('click', () => {
      const was = row.getAttribute('aria-pressed') === 'true'
      takePart()
      uncover()
      if (!walls.hasAttribute('data-on')) open(true)
      wall(was ? null : Number(row.dataset.wall))
    })
  }

  return {
    finish: () => {
      if (settled) return
      settled = true
      pointer.away()
      works(false)
      read(1)
      finds(true)
      for (const check of checks) toggle(check, true)
      storey(ALL)
      open(false)
    },
    reset: () => {
      settled = false
      pointer.away()
      works(false)
      read(0)
      finds(false)
      for (const check of checks) toggle(check, false)
      open(false)
      scan(GROUND)
    },
    leave: async () => {
      await wait(READ_MS)
      settled = false
      open(false)
      storey(ALL)
      await wait(300)
      finds(false)
      for (const check of [...checks].reverse()) toggle(check, false)
      await wait(150)
      scan(GROUND)
      read(0)
      works(true)
      await wait(450)
    },
    story: async () => {
      works(true)
      await wait(500)
      for (const [step, shown] of [GROUND, LOWER, UPPER].entries()) {
        scan(shown)
        await tween(CHECK_MS, (share) => read((step + share) / checks.length))
        toggle(checks[step], true)
      }
      storey(ALL)
      await wait(250)
      works(false)
      await wait(TURN_MS)
      finds(true)
      await wait(1500)

      const resting = crop === 'narrow' ? ([200, 240] as const) : ([crop === 'wide' ? 760 : 420, 290] as const)
      pointer.enter(resting)
      await wait(200)
      await pointer.press(finding, 0.5)
      open(true)
      await wait(1300)
      for (const shown of [SOUTH, NORTH]) {
        await pointer.press(button('wall', shown), 0.4)
        wall(shown)
        await wait(1500)
      }
      await pointer.press(finding, 0.5)
      open(false)
      await wait(400)
      await pointer.aside(resting)
      pointer.away()
    },
  }
}
