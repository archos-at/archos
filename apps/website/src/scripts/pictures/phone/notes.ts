import { cursorOf, type Point } from '../cursors'
import { peeksOf } from '../peeks'
import { say, toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'

const PLAN: View = { at: [1215, 270], zoom: 0.72, lift: 34 }
const STAIRS: View = { at: [1215, 330], zoom: 0.95 }
const BY_DROP: Point = [1290, 402]
const HOMES = { jonathan: [1290, 402], lena: [1060, 170] } as const satisfies Record<string, Point>
const ASIDE: Point = [1286, 300]
const SPEAKS: Point = [1050, 236]

export function directNotes(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween, speak } = player
  const { peek, isOpen } = peeksOf(player)
  const look = cameraOf(player)
  const [jonathan, lena] = [cursorOf(player, 'jonathan'), cursorOf(player, 'lena')]
  const [area, place, spoken] = [one('[data-area]'), one('[data-place]'), one('[data-spoken]')]
  const asked = one('[data-asked]')
  const question = asked.textContent ?? ''
  const answer = spoken.dataset.text ?? ''

  const pin = one('[data-pin]')
  const thanks = one('[data-plane]').dataset.thanks ?? ''

  const works = (on: boolean): void => {
    one('[data-agent]').toggleAttribute('data-working', on)
    toggle(one('[data-working-line]'), on)
  }
  const points = (on: boolean): void => {
    pin.setAttribute('aria-pressed', String(on))
    one('[data-note]').toggleAttribute('data-pointed', on)
  }
  const says = (on: boolean): void => place.setAttribute('aria-pressed', String(on))
  const draw = (share: number): void => area.style.setProperty('--drawn', String(share))
  const rest = (ended: boolean): void => {
    jonathan.place(ended ? ASIDE : HOMES.jonathan)
    lena.place(HOMES.lena)
  }
  const shows = (on: boolean): void => {
    works(false)
    peek(null)
    points(false)
    lena.says(null)
    say(asked, question)
    look(on ? STAIRS : PLAN)
    toggle(area, on)
    say(spoken, on ? answer : '')
    for (const part of ['[data-place] > .app-mark', '[data-pin]', '[data-note]', '[data-agent]', '[data-sources]']) toggle(one(part), on)
    says(on)
  }

  place.addEventListener('click', () => {
    const was = place.getAttribute('aria-pressed') === 'true'
    takePart()
    says(!was)
  })
  pin.addEventListener('click', () => {
    const was = pin.getAttribute('aria-pressed') === 'true'
    takePart()
    points(!was)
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
      toggle(pin, true)
      toggle(one('[data-note]'), true)
      say(asked, '')
    },
    story: async () => {
      await speak(asked, question)
      await wait(200)
      await jonathan.go(ASIDE)
      works(true)
      toggle(one('[data-agent]'), true)
      look(STAIRS)
      await wait(1500)
      toggle(area, true)
      await tween(700, (share) => draw(1 - (1 - share) ** 3))
      works(false)
      toggle(one('[data-place] > .app-mark'), true)
      await wait(300)
      says(true)
      await speak(spoken, answer)
      await wait(300)
      toggle(one('[data-sources]'), true)
    },
    tour: async () => {
      await lena.go(BY_DROP)
      await lena.press()
      points(true)
      await wait(900)
      await lena.go(SPEAKS)
      points(false)
      lena.says(thanks)
      await wait(2200)
      lena.says(null)
    say(asked, question)
      await lena.go(HOMES.lena)
    },
  }
}
