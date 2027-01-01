import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { useFlightFrom } from './flight'

const places: Record<string, DOMRect> = {}
let land: (() => void) | undefined

beforeEach(() => {
  places.field = new DOMRect(100, 600, 200, 20)
  places.thread = new DOMRect(500, 80, 220, 36)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return places[this.getAttribute('data-place') ?? ''] ?? new DOMRect()
  })
  Element.prototype.animate = vi.fn(() => {
    const animation = { cancel: vi.fn() } as unknown as Animation
    land ??= () => animation.onfinish?.({} as AnimationPlaybackEvent)
    return animation
  }) as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  vi.restoreAllMocks()
  land = undefined
  delete (Element.prototype as Partial<Element>).animate
})

function Arriving() {
  const bubble = useRef<HTMLParagraphElement>(null)
  useFlightFrom(bubble, '[data-place="field"]')
  return (
    <p ref={bubble} data-place="thread">
      Nur für Wien
    </p>
  )
}

const page = (withField: boolean) => (
  <>
    <Arriving />
    {withField && <span data-place="field">Nur für Wien</span>}
  </>
)

test('is carried from where it was written to where it stands, and only one is left when it lands', () => {
  render(page(true))
  const carried = document.querySelector<HTMLElement>('body > p[aria-hidden]')!
  expect(carried.style.left).toBe('500px')
  expect(vi.mocked(Element.prototype.animate).mock.calls[0]?.[0]).toEqual([{ transform: 'translate(-400px, 520px)' }, { transform: 'none' }])
  land?.()
  expect(screen.getAllByText('Nur für Wien', { selector: 'p' })).toHaveLength(1)
})

test('is simply there when it was not written on this page, or stands out of view', () => {
  render(page(false))
  places.thread = new DOMRect(500, -300, 220, 36)
  render(page(true))
  expect(Element.prototype.animate).not.toHaveBeenCalled()
})
