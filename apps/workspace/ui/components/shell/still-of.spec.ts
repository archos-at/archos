import { afterEach, describe, expect, test, vi } from 'vitest'

import { stillOf } from './still-of'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function page(html: string): HTMLElement {
  const main = document.createElement('main')
  main.id = 'main-content'
  main.innerHTML = html
  document.body.append(main)
  return main
}

function placed(original: HTMLElement): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const still = stillOf(original)
  still.placeIn(host)
  return still.element
}

describe('stillOf', () => {
  test('keeps what was typed and what was picked', () => {
    const main = page('<textarea></textarea><input><select><option>a</option><option>b</option></select>')
    main.querySelector('textarea')!.value = 'Wie breit muss die Treppe sein?'
    main.querySelector('input')!.value = 'GK4'
    main.querySelector('select')!.value = 'b'

    const still = placed(main)

    expect(still.querySelector('textarea')).toHaveValue('Wie breit muss die Treppe sein?')
    expect(still.querySelector('input')).toHaveValue('GK4')
    expect(still.querySelector('select')).toHaveValue('b')
  })

  test('stands scrolled where the original was scrolled', () => {
    const main = page('<div data-list></div>')
    main.querySelector('[data-list]')!.scrollTop = 480
    const scrolls = vi.spyOn(Element.prototype, 'scrollTo').mockImplementation(() => {})

    const still = placed(main)

    expect(scrolls).toHaveBeenCalledTimes(1)
    expect(scrolls.mock.contexts[0]).toBe(still.querySelector('[data-list]'))
    expect(scrolls).toHaveBeenCalledWith({ top: 480, left: 0, behavior: 'instant' })
  })

  test('takes the place of the original, not its name, and loads nothing again', () => {
    const main = page('<iframe src="/view"></iframe>')
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(new DOMRect(272, 0, 928, 700))

    const still = placed(main)

    expect(document.getElementById('main-content')).toBe(main)
    expect(still).toHaveStyle({ position: 'absolute', width: '928px', height: '700px' })
    expect(still.style.inset).toBe('0px auto auto 272px')
    expect(still.querySelector('iframe')).not.toHaveAttribute('src')
  })
})
