import { FLOORS, house, UNRATED_WALL } from '../../lib/building/house'
import type { Pose } from '../../lib/building/drawing'
import { POSES } from '../../lib/building/poses'
import { arrive, leave, mountStage, place, settle, whenSeen, wireStoryButton } from '../stage'

const POSTER = { width: 1000, height: 800 }
const PIN_HEIGHT = 2.4

export function mountModel(root: HTMLElement): void {
  const pin = root.querySelector<HTMLElement>('[data-pin]')
  const finding = root.querySelector<HTMLElement>('[data-finding]')
  const passed = [...root.querySelectorAll<HTMLElement>('[data-passed]')]
  const buttons = [...root.querySelectorAll<HTMLElement>('[data-level]')]
  let pinned = 0

  const stage = mountStage(root, {
    building: house,
    pose: POSES.exploded,
    poster: POSTER,
    lean: 6,
    turns: matchMedia('(pointer: fine)').matches,
    over: ({ at, pen, colours }) => {
      const [x, y, z] = UNRATED_WALL.at
      const [foot, head] = [at([x, y, z], UNRATED_WALL.level), at([x, y, z + PIN_HEIGHT * pinned], UNRATED_WALL.level)]
      if (pinned > 0) pen.lines([[foot, head]], colours.ink, 1.25, [], pinned)
      place(pin, head)
    },
  })
  if (!stage) {
    arrive(finding, ...passed)
    return
  }

  const show = (level: string): void => buttons.forEach((button) => (button.ariaPressed = String(button.dataset.level === level)))
  const look = (level: string): Partial<Pose> => {
    if (level === '') return { ...POSES.exploded, alone: 0, aloneLevel: stage.pose.aloneLevel, yaw: POSES.exploded.yaw }
    const storey = Number(level)
    return { ...POSES.exploded, alone: 1, aloneLevel: storey, pitch: 38, apart: 7, z: FLOORS[storey] + 1 + storey * 7, across: 44 }
  }
  const goTo = (level: string, lasts: number): Promise<void> => {
    show(level)
    if (level !== '') stage.pose.aloneLevel = Number(level)
    return stage.move(look(level), lasts)
  }
  const markWalls = (): Promise<void> => {
    stage.marked.set('unrated', 1)
    arrive(pin?.firstElementChild, finding)
    return stage.tween(600, (share) => (pinned = share), settle)
  }

  const story = async (): Promise<void> => {
    pinned = 0
    stage.marked.clear()
    leave(pin?.firstElementChild, finding, ...passed)
    Object.assign(stage.pose, POSES.closed, { across: 48, yaw: -56 })
    show('')
    await stage.wait(300)
    await stage.move(POSES.exploded, 1900)
    for (const [i, level] of ['2', '1', '0'].entries()) {
      await goTo(level, 1100)
      if (level === '1') await markWalls()
      arrive(passed[i])
      await stage.wait(level === '1' ? 1500 : 700)
    }
    await goTo('', 1300)
  }

  const finish = (): void => {
    stage.takeOver()
    pinned = 1
    stage.marked.set('unrated', 1)
    arrive(pin?.firstElementChild, finding, ...passed)
  }
  buttons.forEach((button) => button.addEventListener('click', () => {
    finish()
    void goTo(button.dataset.level ?? '', 900)
  }))
  root.addEventListener('visual:taken', finish)
  wireStoryButton(root, stage, () => stage.play(story))
  whenSeen(root, () => stage.play(story))
}
