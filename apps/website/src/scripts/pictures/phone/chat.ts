import { say, toggle, type Player } from '../player'

const KEY_MS = 42
const PRESS_MS = 160
const FLIGHT_MS = 620

export interface Chat {
  rest: () => void
  /** Puts one message on top of the chat, or none, without anyone writing it. */
  stands: (index: number | null) => void
  /** Writes a message into the field, sends it, and lets it fly to its place. */
  sends: (index: number, leaves?: () => void) => Promise<void>
}

export const chatOf = ({ one, all, wait }: Player): Chat => {
  const [composer, typed, messages, greetings] = [one('[data-composer]'), one('[data-typed]'), all('[data-message]'), all('[data-greeting]')]

  const rest = (): void => {
    composer.removeAttribute('data-typing')
    composer.removeAttribute('data-pressed')
    composer.removeAttribute('data-tall')
    say(typed, typed.dataset.placeholder ?? '')
  }
  const stands = (index: number | null): void => {
    for (const greeting of greetings) toggle(greeting, index === null)
    messages.forEach((message, at) => {
      const leaves = message.hasAttribute('data-on') && index !== null
      message.toggleAttribute('data-past', leaves && at < Number(index))
      message.toggleAttribute('data-ahead', leaves && at > Number(index))
      toggle(message, at === index)
    })
  }

  return {
    rest,
    stands,
    sends: async (index, leaves) => {
      const message = messages[index]
      message.removeAttribute('data-past')
      message.removeAttribute('data-ahead')
      const text = (message.dataset.message || message.textContent) ?? ''
      composer.toggleAttribute('data-typing', true)
      for (let count = 1; count <= text.length; count += 1) {
        say(typed, text.slice(0, count))
        if (typed.scrollWidth > typed.clientWidth) composer.toggleAttribute('data-tall', true)
        await wait(KEY_MS)
      }
      await wait(320)
      composer.toggleAttribute('data-pressed', true)
      await wait(PRESS_MS)
      rest()
      stands(index)
      leaves?.()
      await wait(FLIGHT_MS)
    },
  }
}

/** A press on the field asks the same question once more. */
export const asksAgain = ({ one, still }: Player, ask: () => Promise<void>): void => {
  one('[data-composer]').addEventListener('click', () => {
    if (!still) void ask().catch(() => undefined)
  })
}
