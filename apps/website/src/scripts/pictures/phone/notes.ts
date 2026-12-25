import { cursorOf, type Point } from '../cursors'
import { peeksOf } from '../peeks'
import { say, toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'

const PLAN: View = { at: [1215, 270], zoom: 0.72, lift: 34 }
const STAIRS: View = { at: [1215, 330], zoom: 0.95 }
const [FROM, TO]: readonly Point[] = [[1160, 376], [1330, 442]]
const HOMES = { jonathan: [1120, 300], lena: [1060, 170] } as const satisfies Record<string, Point>
const ASIDE: Point = [1286, 300]
const READS: Point = [1072, 300]

export function directNotes(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween, speak } = player
  const { peek, isOpen } = peeksOf(player)
  const look = cameraOf(player)
  const [jonathan, lena] = [cursorOf(player, 'jonathan'), cursorOf(player, 'lena')]
  const [area, place, spoken] = [one('[data-area]'), one('[data-place]'), one('[data-spoken]')]
  const answer = spoken.dataset.text ?? ''

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const says = (on: boolean): void => place.setAttribute('aria-pressed', String(on))
  const draw = (share: number): void => area.style.setProperty('--drawn', String(share))
  const rest = (ended: boolean): void => {
    jonathan.place(ended ? ASIDE : HOMES.jonathan)
    lena.place(HOMES.lena)
  }
  const shows = (on: boolean): void => {
    works(false)
    peek(null)
    look(on ? STAIRS : PLAN)
    toggle(area, on)
    say(spoken, on ? answer : '')
    for (const part of ['[data-place] > .app-mark', '[data-question]', '[data-sources]']) toggle(one(part), on)
    says(on)
  }

  place.addEventListener('click', () => {
    const was = place.getAttribute('aria-pressed') === 'true'
    takePart()
    says(!was)
  })
  all('[data-source]').forEach((source, index) => source.addEventListener('click', () => {
    const was = isOpen(index)
    takePart()
    peek(was ? null : index)
  }))
  for (const card of all('[data-peek]')) card.addEventListener('click', takePart)

  return {
    lookMs: 3200,
    finish: () => {
      draw(1)
      shows(true)
      rest(true)
    },
    reset: () => {
      shows(false)
      draw(0)
      rest(false)
    },
    leave: async () => {
      shows(false)
      await wait(300)
      await jonathan.go(HOMES.jonathan)
      await wait(300)
    },
    story: async () => {
      toggle(one('[data-question]'), true)
      await wait(500)
      toggle(area, true)
      await jonathan.go(FROM)
      await jonathan.press()
      await tween(800, (share) => {
        const along = 1 - (1 - share) ** 3
        draw(along)
        jonathan.place([FROM[0] + (TO[0] - FROM[0]) * along, FROM[1] + (TO[1] - FROM[1]) * along])
      })
      await wait(200)
      await jonathan.go(ASIDE)
      look(STAIRS)
      works(true)
      await wait(1700)
      toggle(one('[data-place] > .app-mark'), true)
      await wait(400)
      says(true)
      await wait(600)
      works(false)
      await wait(200)
      await speak(spoken, answer)
      await wait(400)
      toggle(one('[data-sources]'), true)
      await wait(1200)
      await lena.go(READS)
      await wait(2600)
      await lena.go(HOMES.lena)
    },
  }
}
