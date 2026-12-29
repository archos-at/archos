import { afterEach, expect, test, vi } from 'vitest'
import { contentOf, fadeOutTakenAway, holdUntilFollowed, lastSightOf } from './lingering'

const fades: { onfinish?: () => void }[] = []

const panelThatFades = () => {
  const panel = document.createElement('div')
  panel.setAttribute('role', 'dialog')
  panel.animate = vi.fn(() => {
    const fade = {}
    fades.push(fade)
    return fade as Animation
  })
  return panel
}

afterEach(() => {
  vi.restoreAllMocks()
  fades.length = 0
  document.body.replaceChildren()
})

test('a panel taken away stands inert in its place until it has faded', () => {
  const panel = panelThatFades()
  fadeOutTakenAway({ panel, scrolled: [] }, document.body)
  expect(panel.isConnected).toBe(true)
  expect(panel).toHaveAttribute('inert')
  expect(panel).not.toHaveAttribute('role')
  expect(panel.style.animation).toBe('none')
  fades[0].onfinish?.()
  expect(panel.isConnected).toBe(false)
})

test('a panel still in use, or one whose place is gone, is left alone', () => {
  const panel = panelThatFades()
  fadeOutTakenAway({ panel, scrolled: [] }, document.createElement('div'))
  expect(panel.isConnected).toBe(false)
  document.body.append(panel)
  fadeOutTakenAway({ panel, scrolled: [] }, document.body)
  expect(panel).toHaveAttribute('role', 'dialog')
})

test('what was written is copied before it goes, what was drawn stays the same element', () => {
  const written = document.createElement('div')
  written.innerHTML = '<p>Minutes</p>'
  const copy = lastSightOf(written).panel
  written.replaceChildren()
  expect(copy).not.toBe(written)
  expect(copy).toHaveTextContent('Minutes')

  const drawn = document.createElement('div')
  drawn.append(document.createElement('canvas'))
  expect(lastSightOf(drawn).panel).toBe(drawn)
})

test('a page keeps the place it was scrolled to', () => {
  const panel = panelThatFades()
  const page = document.createElement('div')
  page.scrollTo = vi.fn()
  panel.append(page)
  fadeOutTakenAway({ panel, scrolled: [{ index: 1, top: 240, left: 0 }] }, document.body)
  expect(page.scrollTo).toHaveBeenCalledWith({ top: 240, left: 0, behavior: 'instant' })
})

test('a picture held over a place goes once what follows is there, and says so', async () => {
  const sight = { panel: panelThatFades(), scrolled: [] }
  const place = document.createElement('div')
  document.body.append(place)
  const stands = { animate: vi.fn(() => ({}) as Animation) }
  vi.spyOn(document, 'createElement').mockImplementationOnce(() => Object.assign(place.cloneNode() as HTMLElement, stands))
  let there = false
  const holds = holdUntilFollowed(sight, place, () => there)
  expect(contentOf(place)).toBeNull()
  expect(holds()).toBe(true)
  there = true
  place.append(document.createElement('p'))
  await vi.waitFor(() => expect(holds()).toBe(false))
  expect(stands.animate).toHaveBeenCalledTimes(1)
  expect(contentOf(place)?.tagName).toBe('P')
})
