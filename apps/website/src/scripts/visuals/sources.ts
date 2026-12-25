import { archive, ARCHIVE_POSE, districtAt, sheetAt, sheetId, type District } from '../../lib/building/archive'
import { mountStage, place, settle, whenSeen, wireStoryButton } from '../stage'

const POSTER = { width: 1000, height: 640 }
/** The sheets each answer is drawn from, in the order the copy names its sources. */
const DRAWN_FROM: readonly (readonly string[])[] = [
  [sheetId('law', 0, 1), sheetId('project', 3, 0), sheetId('project', 0, 4), sheetId('office', 3, 4)],
  [sheetId('law', 1, 2), sheetId('project', 2, 0), sheetId('project', 1, 4)],
  [sheetId('project', 0, 3), sheetId('project', 3, 1), sheetId('office', 2, 3)],
]
const RISEN = [2.9, 2.1, 3, 2.5]

export function mountSources(root: HTMLElement): void {
  const asks = [...root.querySelectorAll<HTMLButtonElement>('[data-ask]')]
  const answers = [...root.querySelectorAll<HTMLElement>('[data-answer]')].map((answer) => JSON.parse(answer.dataset.sources ?? '[]') as string[])
  const labels = [...root.querySelectorAll<HTMLElement>('[data-source]')]
  const districts = [...root.querySelectorAll<HTMLElement>('[data-district]')]
  const widths = districts.map(() => 0)
  let open = 0

  const stage = mountStage(root, {
    building: archive,
    pose: ARCHIVE_POSE,
    poster: POSTER,
    lean: 7,
    over: ({ at, pen, colours, left }) => {
      districts.forEach((label, i) => {
        const [x, y] = at(districtAt(label.dataset.district as District))
        widths[i] ||= (label.firstElementChild as HTMLElement).offsetWidth
        place(label, [Math.max(left + widths[i] / 2 + 8, x - 14), y + 10])
      })
      DRAWN_FROM[open].forEach((id, i) => {
        const [x, y, z] = sheetAt(id)
        const lift = stage?.lifted.get(id) ?? 0
        const [foot, sheet, head] = [at([x, y, z]), at([x, y, z + lift]), at([x, y, z + lift + 0.9])]
        const share = Math.min(1, lift / RISEN[i])
        pen.lines([[foot, sheet]], colours.mark, 1, [3, 3], share * 0.9)
        pen.lines([[sheet, head]], colours.ink, 1, [], share)
        place(labels[i], head)
      })
    },
  })
  if (!stage) return

  const label = (index: number): void => labels.forEach((element, i) => {
    const text = answers[index][i]
    const tag = element.firstElementChild as HTMLElement
    element.hidden = !text
    if (text) tag.textContent = text
  })
  const show = (index: number): void => asks.forEach((ask, i) => (ask.ariaExpanded = String(i === index)))
  const sink = async (): Promise<void> => {
    const up = [...stage.lifted].filter(([, lift]) => lift > 0)
    labels.forEach((element) => element.firstElementChild?.classList.remove('is-in'))
    if (up.length === 0) return
    await stage.tween(420, (share) => up.forEach(([id, lift]) => {
      stage.lifted.set(id, lift * (1 - share))
      if (share === 1) stage.marked.delete(id)
    }))
  }
  const rise = async (index: number): Promise<void> => {
    open = index
    label(index)
    await Promise.all(DRAWN_FROM[index].map(async (id, i) => {
      await stage.wait(i * 160)
      stage.marked.set(id, 1)
      labels[i].firstElementChild?.classList.add('is-in')
      await stage.tween(900, (share) => void stage.lifted.set(id, RISEN[i] * share), settle)
    }))
  }
  const answer = async (index: number): Promise<void> => {
    show(index)
    await sink()
    await rise(index)
  }

  const story = async (): Promise<void> => {
    Object.assign(stage.pose, { yaw: -58, pitch: 30, across: 25 })
    void stage.move({ yaw: ARCHIVE_POSE.yaw, pitch: ARCHIVE_POSE.pitch, across: ARCHIVE_POSE.across }, 2400, settle)
    await stage.wait(700)
    for (let i = 0; i < DRAWN_FROM.length; i += 1) {
      await answer(i)
      await stage.wait(i < DRAWN_FROM.length - 1 ? 2600 : 0)
    }
  }

  asks.forEach((ask, i) => ask.addEventListener('click', () => {
    stage.takeOver()
    void stage.move({ yaw: ARCHIVE_POSE.yaw, pitch: ARCHIVE_POSE.pitch, across: ARCHIVE_POSE.across }, 600)
    void answer(i)
  }))
  wireStoryButton(root, stage, () => stage.play(story))
  whenSeen(root, () => stage.play(story))
}
