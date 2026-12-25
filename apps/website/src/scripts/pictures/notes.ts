import { cursorOf, type Point } from './cursors'
import { peeksOf } from './peeks'
import { say, toggle, type Player, type Scene } from './player'

const AREA = { wide: [1160, 376], middle: [1160, 376], narrow: [940, 376] } as const
const AREA_SIZE = [170, 66] as const
const HOMES = {
  wide: { lena: [250, 395], jonathan: [1420, 335] },
  middle: { lena: [560, 398], jonathan: [1350, 335] },
  narrow: { lena: [622, 296], jonathan: [780, 396] },
} as const satisfies Record<string, Record<'lena' | 'jonathan', Point>>
const CARD_WIDTH = 272
const CARD_HEIGHT = 100
const TYPED_MS = 26
const SHORT = 32

export function directNotes(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween, speak, crop, scene } = player
  const lena = cursorOf(player, 'lena')
  const jonathan = cursorOf(player, 'jonathan')
  const frame = one('.app-window')
  const plan = one('[data-plan]')
  const area = one('[data-area]')
  const mark = one('[data-area] > .app-mark')
  const agent = one('[data-agent]')
  const spoken = one('[data-text]')
  const entry = one('[data-entry="1"]')
  const entryText = entry.firstElementChild as HTMLElement
  const reply = one('[data-answer] p').textContent ?? ''
  const answer = spoken.dataset.text ?? ''
  const words = frame.dataset
  const homes = HOMES[crop]
  const clearOfSecond: Point = { wide: [330, 345], middle: [404, 362], narrow: [470, 352] }[crop] as unknown as Point
  const aside: Point = crop === 'narrow' ? [622, 296] : [560, 420]
  const cursors = all('[data-cursor]')

  const open = (number: number | null): void => {
    for (const pin of all('[data-covered]')) pin.removeAttribute('data-covered')
    for (const card of all('[data-card]')) toggle(card, card.dataset.card === String(number))
    for (const pin of all('[data-pin]')) pin.setAttribute('aria-expanded', String(pin.dataset.pin === String(number)))
    if (crop === 'narrow' && number !== null && number < 3) frame.classList.toggle('is-panned', number === 2)
  }
  const { peek, isOpen } = peeksOf(player)
  const draw = (share: number): void => {
    delete area.dataset.leaving
    area.style.setProperty('--drawn', String(share))
  }
  const works = (on: boolean): void => {
    agent.toggleAttribute('data-working', on)
    toggle(one('[data-working-line]'), on)
  }
  const answers = (on: boolean): void => {
    toggle(one('[data-spoken]'), on)
    toggle(mark, on)
    mark.toggleAttribute('data-open', on)
  }
  const types = (text: string | null): void => {
    entry.toggleAttribute('data-typing', text !== null)
    entry.toggleAttribute('data-short', (text ?? '').length < SHORT)
    say(entryText, text ?? '')
  }
  const quiet = (): void => {
    lena.says(null)
    jonathan.says(null)
    peek(null)
    for (const empty of all('[data-draft]:not([data-written])')) empty.remove()
  }
  const rest = (glide: boolean): void => {
    for (const cursor of cursors) cursor.classList.toggle('is-resting', glide)
    lena.place(homes.lena)
    jonathan.place(homes.jonathan)
  }

  const complete = (): void => {
    quiet()
    works(false)
    draw(1)
    toggle(agent, true)
    say(spoken, answer)
    answers(true)
    toggle(one('[data-sources]'), true)
    types(null)
    toggle(one('[data-answer]'), true)
  }

  const asks = async (): Promise<void> => {
    const [x, y] = AREA[crop]
    const [w, h] = AREA_SIZE
    const [from, to]: [Point, Point] = crop === 'narrow' ? [[x + w, y + h], [x, y]] : [[x, y], [x + w, y + h]]
    await jonathan.go(from)
    await jonathan.press()
    await tween(700, (share) => {
      const along = 1 - (1 - share) ** 3
      draw(along)
      jonathan.place([from[0] + (to[0] - from[0]) * along, from[1] + (to[1] - from[1]) * along])
    })
    await wait(200)
    works(true)
    toggle(agent, true)
    await wait(300)
    await jonathan.go(crop === 'narrow' ? [x - 40, y + 20] : [x + w * 0.45, y + h + 14])
    await wait(1100)
    works(false)
    answers(true)
    await speak(spoken, answer)
    await wait(250)
    toggle(one('[data-sources]'), true)
    await wait(900)
    await jonathan.go(homes.jonathan)
    jonathan.says(words.thanks ?? null)
    await wait(1500)
    jonathan.says(null)
  }
  const replies = async (): Promise<void> => {
    await wait(700)
    const [x, y] = crop === 'narrow' ? [656, 188] : [655, 190]
    await lena.go([x, y])
    await lena.press()
    open(1)
    await lena.go(aside)
    await wait(300)
    await lena.go(crop === 'narrow' ? [780, 215] : [800, 330])
    await lena.press()
    void lena.go(aside).catch(() => undefined)
    for (let typed = 1; typed <= reply.length; typed += 1) {
      types(reply.slice(0, typed))
      await wait(TYPED_MS)
    }
    await wait(350)
    types(null)
    toggle(one('[data-answer]'), true)
    await wait(500)
  }
  const picksUp = async (): Promise<void> => {
    open(null)
    if (crop === 'narrow') {
      frame.classList.add('is-panned')
      await wait(1000)
    }
    await lena.go([450, 252])
    await lena.press()
    void lena.go(clearOfSecond).catch(() => undefined)
    open(2)
    await wait(900)
    lena.says(words.soon ?? null)
    await wait(1700)
    lena.says(null)
  }

  for (const pin of all('[data-pin]')) {
    pin.addEventListener('click', (event) => {
      event.stopPropagation()
      const was = pin.getAttribute('aria-expanded') === 'true'
      takePart()
      open(was ? null : Number(pin.dataset.pin))
      if (pin.dataset.pin === '2') lena.place(clearOfSecond)
    })
  }
  for (const card of [...all('.app-card'), area]) card.addEventListener('click', (event) => event.stopPropagation())
  for (const close of all('[data-close]')) {
    close.addEventListener('click', (event) => {
      event.stopPropagation()
      takePart()
      open(null)
    })
  }
  for (const form of all<HTMLFormElement>('form[data-entry]')) {
    const [input, card] = [form.querySelector('input'), form.closest<HTMLElement>('[data-card]')]
    const said = scene.querySelector<HTMLTemplateElement>('[data-said-by-you]')
    if (!input || !card || !said) continue
    const keepsOpen = (): void => {
      takePart()
      open(Number(card.dataset.card))
    }
    card.addEventListener('click', keepsOpen)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const text = input.value.trim()
      if (!text) return
      const message = said.content.cloneNode(true) as DocumentFragment
      say(message.querySelector('p') as HTMLElement, text)
      for (const earlier of card.querySelectorAll('[data-said]')) earlier.remove()
      card.querySelector('.app-thread')?.append(message)
      form.reset()
      input.blur()
    })
  }
  const shows = (index: number): void => {
    const was = isOpen(index)
    takePart()
    open(null)
    peek(was ? null : index)
  }
  for (const chip of all('[data-source]')) chip.addEventListener('click', () => shows(Number(chip.dataset.source)))
  for (const asked of [area, one('[data-ask]')]) asked.addEventListener('click', () => shows(0))
  one('[data-add]').addEventListener('click', () => {
    takePart()
    leaveNote(0.46, 0.34)
  })
  for (const face of all('[data-show]')) {
    face.addEventListener('click', () => {
      takePart()
      if (face.dataset.show === 'tobias') return open(1)
      open(null)
      const [who, text] = face.dataset.show === 'lena' ? [lena, words.soon] : [jonathan, words.looking]
      who.says(text ?? null)
      globalThis.setTimeout(() => who.says(null), 2600)
    })
  }
  plan.addEventListener('click', (event) => {
    const box = plan.getBoundingClientRect()
    takePart()
    leaveNote((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
  })

  function leaveNote(across: number, down: number): void {
    const template = scene.querySelector<HTMLTemplateElement>('[data-mine]')
    if (!template) return
    for (const earlier of all('[data-draft]')) earlier.remove()
    const draft = document.createElement('div')
    draft.dataset.draft = ''
    draft.append(template.content.cloneNode(true))
    plan.append(draft)
    const k = plan.offsetWidth / 1740
    const [x, y] = [across * plan.offsetWidth, down * plan.offsetHeight]
    const [pin, card] = [draft.querySelector<HTMLElement>('[data-pin]'), draft.querySelector<HTMLElement>('[data-card]')]
    const [form, input] = [draft.querySelector('form'), draft.querySelector('input')]
    if (!pin || !card || !form || !input) return
    const pan = Number(getComputedStyle(frame).getPropertyValue('--pan')) * k
    const right = crop === 'narrow' ? pan + frame.offsetWidth - 8 : (agent.offsetLeft - plan.offsetLeft) + pan - 12
    const beside = x + 40 + CARD_WIDTH > right ? x - CARD_WIDTH - 14 : x + 40
    const at = (element: HTMLElement, left: number, top: number): void => {
      element.style.setProperty('--x', String(left / k))
      element.style.setProperty('--y', String(top / k))
    }
    at(pin, x, y)
    if (crop === 'narrow') at(card, Math.max(pan + 8, Math.min(x - CARD_WIDTH / 2, right - CARD_WIDTH)), y < 200 ? y + 10 : y - CARD_HEIGHT - 32)
    else at(card, Math.max(pan + 8, beside), Math.max(8, Math.min(y - 40, 330 - CARD_HEIGHT)))
    for (const element of [pin, card]) element.addEventListener('click', (event) => event.stopPropagation())
    open(3)
    const covers = card.getBoundingClientRect()
    for (const other of all('[data-pin]')) {
      const { left, right: end, top, bottom } = other.getBoundingClientRect()
      other.toggleAttribute('data-covered', other !== pin && end > covers.left && left < covers.right && bottom > covers.top && top < covers.bottom)
    }
    input.focus({ preventScroll: true })
    pin.addEventListener('click', () => open(card.hasAttribute('data-on') ? null : 3))
    draft.querySelector('[data-close]')?.addEventListener('click', () => (form.hidden ? open(null) : draft.remove()))
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const text = input.value.trim()
      const body = draft.querySelector<HTMLElement>('[data-body]')
      if (!text || !body) return
      say(body, text)
      draft.dataset.written = ''
      form.hidden = true
      form.nextElementSibling?.removeAttribute('hidden')
      input.blur()
    })
  }

  return {
    finish: () => {
      complete()
      open(1)
      rest(!player.still)
    },
    reset: () => {
      for (const said of all('[data-said]')) said.remove()
      quiet()
      works(false)
      answers(false)
      draw(0)
      types(null)
      open(null)
      frame.classList.remove('is-panned')
      toggle(agent, false)
      toggle(one('[data-sources]'), false)
      toggle(one('[data-answer]'), false)
      for (const cursor of cursors) cursor.classList.remove('is-resting')
      lena.place(homes.lena)
      jonathan.place(homes.jonathan)
    },
    leave: async () => {
      quiet()
      open(null)
      rest(true)
      await wait(350)
      for (const draft of all('[data-draft]')) draft.remove()
      toggle(agent, false)
      mark.removeAttribute('data-open')
      toggle(mark, false)
      area.dataset.leaving = ''
      frame.classList.remove('is-panned')
      await wait(700)
    },
    story: async () => {
      await wait(500)
      await asks()
      await replies()
      await wait(900)
      await picksUp()
      await wait(900)
    },
  }
}
