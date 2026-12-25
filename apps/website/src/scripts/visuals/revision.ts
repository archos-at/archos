import type { Pose } from '../../lib/building/drawing'
import { CHANGES, FLOORS, house, PLAN_CUT, UPPER } from '../../lib/building/house'
import { POSES } from '../../lib/building/poses'
import { arrive, leave, mountStage, place, settle, typeOut, wireStoryButton } from '../stage'

const POSTER = { width: 1100, height: 900 }
const PIN_HEIGHT = 2.6
const PIN_CLEAR = 24
const SHORTEST_STEM = 34
const ROOF = 10

export function mountRevision(root: HTMLElement): void {
  const pins = [...root.querySelectorAll<HTMLElement>('[data-pin]')]
  const rows = [...root.querySelectorAll<HTMLElement>('[data-change]')]
  const question = root.querySelector<HTMLElement>('[data-question]')
  const dropped = CHANGES.map(() => 0)
  let chosen = -1
  let view: 'model' | 'plan' = 'model'

  const stage = mountStage(root, {
    building: house,
    pose: { ...POSES.closed, revision: 0 },
    poster: POSTER,
    lean: 5,
    turns: true,
    over: ({ at, pen, colours, left }) => {
      CHANGES.forEach(({ at: [x, y, z] }, i) => {
        const share = dropped[i]
        const foot = at([x, y, z], UPPER)
        const [headX, headY] = at([x, y, z + PIN_HEIGHT + (1 - share) * 5], UPPER)
        const head = [headX, Math.min(headY, foot[1] - SHORTEST_STEM)] as const
        place(pins[i], head)
        pins[i].style.visibility = head[0] < left + PIN_CLEAR ? 'hidden' : ''
        if (share <= 0) return
        const colour = colours.ink
        pen.lines([[foot, head]], colour, 1.25, [], share)
        pen.fill(Array.from({ length: 16 }, (_, k) => [foot[0] + Math.cos((k * Math.PI) / 8) * 3, foot[1] + Math.sin((k * Math.PI) / 8) * 3] as const), colour, share)
      })
    },
  })
  if (!stage) {
    arrive(question, ...rows)
    return
  }

  const press = (selector: string, matches: (button: HTMLElement) => boolean): void =>
    root.querySelectorAll<HTMLElement>(selector).forEach((button) => (button.ariaPressed = String(matches(button))))
  const showState = (state: number): void => press('[data-state]', (button) => Number(button.dataset.state) === state)
  const showView = (next: typeof view): void => {
    view = next
    press('[data-view]', (button) => button.dataset.view === next)
  }
  const mark = (i: number, to: number, lasts = 320): Promise<void> => {
    const { id } = CHANGES[i]
    const from = stage.marked.get(id) ?? 0
    return stage.tween(lasts, (share) => void stage.marked.set(id, from + (to - from) * share))
  }
  const choose = (i: number): void => {
    chosen = i
    rows.forEach((row, k) => row.querySelector('button')?.setAttribute('aria-pressed', String(k === i)))
    pins.forEach((pin, k) => pin.firstElementChild?.classList.toggle('is-chosen', k === i))
  }
  const drop = (i: number): Promise<void> => {
    arrive(pins[i].firstElementChild)
    return stage.tween(720, (share) => (dropped[i] = share), settle)
  }

  const overview = (): Partial<Pose> => (view === 'plan' ? POSES.plan : { ...POSES.opened, across: 50 })
  const closeTo = (i: number): Partial<Pose> => {
    const [x, y] = CHANGES[i].at
    return view === 'plan'
      ? { ...POSES.plan, x, y, across: 24 }
      : { ...POSES.opened, x, y, z: FLOORS[UPPER] + 1, yaw: -26 - i * 5, pitch: 44, across: 23 }
  }
  /** Where a pose is headed, without the parts of it another movement holds. */
  const camera = ({ revision: _revision, ...to }: Partial<Pose>): Partial<Pose> => to

  const story = async (): Promise<void> => {
    choose(-1)
    showView('model')
    showState(0)
    leave(question, ...rows, ...pins.map((pin) => pin.firstElementChild))
    dropped.fill(0)
    CHANGES.forEach(({ id }) => stage.marked.set(id, 1))
    Object.assign(stage.pose, POSES.closed, { revision: 0, cutZ: ROOF, yaw: -44 })
    void stage.move({ yaw: -32 }, 2600, settle)
    await stage.wait(500)
    if (question) await typeOut(stage, question, 900)
    await stage.wait(250)
    await stage.move({ ...camera({ ...POSES.opened, across: 50 }), cutZ: FLOORS[UPPER] + PLAN_CUT }, 1900)
    await stage.wait(200)
    showState(1)
    await stage.move({ revision: 1 }, 1100)
    for (let i = 0; i < CHANGES.length; i += 1) {
      choose(i)
      arrive(rows[i])
      void drop(i)
      await stage.move(camera(closeTo(i)), 1300)
      await stage.wait(1100)
    }
    choose(-1)
    CHANGES.forEach((_, i) => void mark(i, 1))
    await stage.move(camera({ ...POSES.opened, across: 50 }), 1500)
  }

  /** The picture the story ends with, for whoever takes over before it is through. */
  const finish = (): void => {
    stage.takeOver()
    if (question?.dataset.text) question.textContent = question.dataset.text
    arrive(question, ...rows, ...pins.map((pin) => pin.firstElementChild))
    dropped.fill(1)
    CHANGES.forEach(({ id }) => stage.marked.set(id, 1))
    stage.pose.cutZ = Math.min(stage.pose.cutZ, FLOORS[UPPER] + PLAN_CUT)
  }

  rows.forEach((row, i) => row.querySelector('button')?.addEventListener('click', () => {
    finish()
    const again = chosen === i
    choose(again ? -1 : i)
    showState(1)
    void stage.move({ ...(again ? overview() : closeTo(i)), revision: 1 }, 1000)
  }))
  root.querySelectorAll<HTMLElement>('[data-state]').forEach((button) => button.addEventListener('click', () => {
    finish()
    const state = Number(button.dataset.state)
    showState(state)
    choose(-1)
    void stage.move({ ...camera(overview()), revision: state }, 900)
    CHANGES.forEach((_, i) => {
      pins[i].firstElementChild?.classList.toggle('is-in', state === 1)
      dropped[i] = state
    })
  }))
  root.querySelectorAll<HTMLElement>('[data-view]').forEach((button) => button.addEventListener('click', () => {
    finish()
    showView(button.dataset.view as typeof view)
    showState(1)
    choose(-1)
    void stage.move({ ...overview(), revision: 1 }, 1200)
  }))
  root.addEventListener('visual:taken', () => {
    finish()
    showState(1)
    void stage.move({ revision: 1 }, 400)
  })

  wireStoryButton(root, stage, () => stage.play(story))
  stage.play(story)
}
