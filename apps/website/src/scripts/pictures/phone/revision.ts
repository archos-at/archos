import { toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'
import { asksAgain, chatOf } from './chat'

const ALL: View = { at: [660, 669], zoom: 0.31 }
const CLOSE: readonly View[] = [
  { at: [570, 530], zoom: 0.56 },
  { at: [618, 798], zoom: 0.56 },
  { at: [765, 900], zoom: 0.56 },
]
const GLIDE_MS = 1000
const READ_MS = 2200
const LOOKS_MS = 700
const FOLLOW_UPS = [
  { message: 1, place: 1 },
  { message: 2, place: 2 },
] as const

export function directRevision(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const look = cameraOf(player)
  const [places, answers] = [all('[data-place]'), all('[data-answer]')]
  const chat = chatOf(player)

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const says = (answer: number | null): void => {
    toggle(one('[data-agent]'), answer !== null)
    answers.forEach((each, at) => toggle(each, at === answer))
  }
  const looksInto = (): void => {
    says(null)
    toggle(one('[data-agent]'), true)
    works(true)
  }
  const show = (place: number | null): void => {
    look(place === null ? ALL : CLOSE[place])
    places.forEach((each, at) => each.setAttribute('aria-pressed', String(at === place)))
    one('[data-stage]').toggleAttribute('data-close', place !== null)
    all('[data-new]').forEach((each, at) => each.toggleAttribute('data-aside', place !== null && at !== place))
    works(false)
    says(place === null ? 0 : place + 1)
  }
  const found = (place: number, on: boolean): void => {
    for (const part of [`[data-new="${place}"]`, `[data-place="${place}"] > .app-mark`]) toggle(one(part), on)
  }

  places.forEach((each, place) => each.addEventListener('click', () => {
    const was = each.getAttribute('aria-pressed') === 'true'
    takePart()
    show(was ? null : place)
  }))

  const shows = (on: boolean): void => {
    chat.rest()
    chat.stands(on ? 0 : null)
    show(null)
    if (!on) says(null)
    for (const place of places.keys()) found(place, on)
  }
  const reset = (): void => shows(false)
  const story = async (): Promise<void> => {
    await chat.sends(0)
    looksInto()
    await wait(LOOKS_MS)
    works(false)
    says(0)
    for (const place of places.keys()) {
      found(place, true)
      await wait(260)
    }
  }
  asksAgain(player, () => {
    takePart()
    reset()
    return story()
  })

  return {
    lookMs: 1600,
    finish: () => shows(true),
    reset,
    story,
    tour: async () => {
      for (const { message, place } of FOLLOW_UPS) {
        await chat.sends(message, () => says(null))
        looksInto()
        await wait(LOOKS_MS)
        show(place)
        await wait(GLIDE_MS + READ_MS)
      }
      chat.stands(0)
      show(null)
      await wait(GLIDE_MS + READ_MS)
    },
  }
}
