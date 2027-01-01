import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawn } from '@/app/dev/_fixtures/cad'
import { STORIES_SCENE, WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { I18nProvider } from '@/i18n'
import type { ChangeOnCard } from '../lib/change-decision'
import { ChangePicture } from './change-picture'
import { NotPictured } from './not-pictured'
import { useChangeSelection, useTakenOutStore } from '../hooks/use-change-selection'

function Picture({ change }: { change: ChangeOnCard }) {
  const selection = useChangeSelection(change.id, change)
  return <ChangePicture change={change} selection={change.status === 'previewed' ? selection : undefined} />
}
const show = (change: ChangeOnCard, without: readonly (string | null)[] = []) => {
  useTakenOutStore.setState({ byChange: { [change.id]: without.flatMap((guid) => guid ?? []) } })
  return render(
    <I18nProvider initialLocale="de">
      <Picture change={change} />
    </I18nProvider>
  )
}
const tabs = () => within(screen.getByTestId('cad-story-tabs')).getAllByRole('radio')
const said = () => tabs().map((tab) => tab.getAttribute('aria-label'))
const shownTab = () => tabs().find((tab) => tab.getAttribute('aria-checked') === 'true')?.textContent
const notDrawn = () => screen.queryByTestId('cad-story-not-drawn')?.textContent ?? null
const on = (story: number) => STORIES_SCENE.changes.filter((row) => row.story === story)

describe('the turn to another story', () => {
  const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
  afterEach(() => {
    vi.unstubAllGlobals()
    if (animate) Object.defineProperty(Element.prototype, 'animate', animate)
    else Reflect.deleteProperty(Element.prototype, 'animate')
  })
  const turns = (id: string, { still = false } = {}) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: still && query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const from: unknown[] = []
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value: ([first]: Keyframe[]) => {
        if (first && 'translate' in first) from.push(first.translate)
        return { finished: Promise.resolve(), cancel: () => {}, stop: () => {} }
      },
    })
    show(drawn(STORIES_SCENE, 'previewed', { id }))
    const atFirst = [...from]
    fireEvent.click(tabs()[2])
    fireEvent.click(tabs()[0])
    return { atFirst, from }
  }

  it('brings a higher story from above and a lower one from below, and the first one without a turn', () => {
    const { atFirst, from } = turns('turns')
    expect(atFirst).toEqual([])
    expect(from).toEqual(['0 -14px', '0 14px'])
  })

  it('stands still for a person who wants no motion', () => {
    expect(turns('still', { still: true }).from).toEqual([])
    expect(shownTab()).toBe('1. OG10')
  })
})

describe('a change over several stories', () => {
  it('has one tab for each story it reaches, from the lowest up, drawn or not, and opens the one with the most changes', () => {
    show(drawn(STORIES_SCENE, 'previewed', { id: 'tabs' }))
    expect(said()).toEqual(['1. OG, 10 Elemente', '2. OG, 15 Elemente, etwas fällt auf', '3. OG, 8 Elemente', 'Dachgeschoss, 5 Elemente, nicht gezeichnet'])
    expect(shownTab()).toBe('2. OG15')
  })

  it('draws the story the person presses', () => {
    show(drawn(STORIES_SCENE, 'previewed', { id: 'press' }))
    expect(screen.queryByLabelText('Grundriss 3. OG')).toBeNull()
    fireEvent.click(tabs()[2])
    expect(shownTab()).toBe('3. OG8')
    expect(screen.getAllByLabelText('Grundriss 3. OG').length).toBeGreaterThan(0)
  })

  it('names every story that changes and is not in the picture, with how many elements', () => {
    show(drawn(STORIES_SCENE, 'previewed', { id: 'named' }))
    expect(notDrawn()).toBeNull()
    fireEvent.click(tabs()[3])
    expect(notDrawn()).toBe('Dachgeschoss: 5 Elemente ändern sich. Dieses Geschoss ist hier nicht gezeichnet.')
    fireEvent.click(tabs()[0])
    expect(notDrawn()).toBeNull()
  })

  it('says at the button how many elements no picture shows, and nothing once the person leaves them out', () => {
    const change = drawn(STORIES_SCENE, 'previewed', { id: 'at-button' })
    const at = (rows: ChangeOnCard['changes']) => (
      <I18nProvider initialLocale="de">
        <NotPictured change={change} rows={rows} />
      </I18nProvider>
    )
    const { rerender } = render(at(change.changes))
    expect(screen.getByTestId('cad-not-pictured').textContent).toBe('5 davon ohne Bild: Dachgeschoss')
    rerender(at(change.changes.filter(({ story }) => story !== 4)))
    expect(screen.queryByTestId('cad-not-pictured')).toBeNull()
  })

  it('offers the way to the CAD program on a story without a picture too', () => {
    const change = drawn(STORIES_SCENE, 'previewed', { id: 'way' })
    render(
      <I18nProvider initialLocale="de">
        <ChangePicture change={change} action={() => <button type="button">In Archicad zeigen</button>} />
      </I18nProvider>
    )
    fireEvent.click(tabs()[3])
    expect(notDrawn()).not.toBeNull()
    expect(screen.getByText('In Archicad zeigen')).toBeTruthy()
  })

  it('names them from the rows where an older connector sent the one plan it knew', () => {
    show(drawn({ ...STORIES_SCENE, picture: WALL_SCENE.picture }, 'previewed', { id: 'older' }))
    expect(said()).toEqual(['Geschoss 1, 10 Elemente, nicht gezeichnet', '2. OG, 15 Elemente, etwas fällt auf', 'Geschoss 3, 8 Elemente, nicht gezeichnet', 'Geschoss 4, 5 Elemente, nicht gezeichnet'])
  })

  it('counts what stays in the change, and speaks of no story the person left out whole', () => {
    show(drawn(STORIES_SCENE, 'previewed', { id: 'without' }), [...on(4), ...on(1).slice(0, 3)].map(({ guid }) => guid))
    expect(said()).toHaveLength(3)
    expect(said()[0]).toBe('1. OG, 7 Elemente')
  })

  it('opens the story where something was not confirmed once it is applied', () => {
    const [missed] = on(3)
    const change = drawn(STORIES_SCENE, 'applied', { id: 'missed' })
    show({ ...change, outcome: { ...change.outcome, notConfirmed: [{ ...missed, found: missed.before }] } as ChangeOnCard['outcome'] })
    expect(shownTab()).toBe('3. OG8')
    expect(said()[2]).toContain('etwas fällt auf')
  })

  it.each([
    ['opens the story with a problem over the one chosen before the result', true, '3. OG8'],
    ['keeps the story chosen before the result where nothing needs a look', false, '1. OG10'],
  ])('%s', (_, missing, opened) => {
    const id = `settles-${missing}`
    const { rerender } = show(drawn(STORIES_SCENE, 'applying', { id }))
    fireEvent.click(tabs()[0])
    const [missed] = on(3)
    const applied = drawn(STORIES_SCENE, 'applied', { id })
    const notConfirmed = missing ? [{ ...missed, found: missed.before }] : []
    rerender(
      <I18nProvider initialLocale="de">
        <Picture change={{ ...applied, outcome: { ...applied.outcome, notConfirmed } as ChangeOnCard['outcome'] }} />
      </I18nProvider>
    )
    expect(shownTab()).toBe(opened)
    fireEvent.click(tabs()[1])
    expect(shownTab()).toBe('2. OG15')
  })

  it('gives the picture the same room on every story', () => {
    show(drawn(STORIES_SCENE, 'previewed', { id: 'room' }))
    const rooms = [0, 1, 2].map((at) => {
      fireEvent.click(tabs()[at])
      const picture = screen.queryByTestId('cad-story-plan') ?? screen.getByTestId('cad-story-space')
      return picture.getAttribute('viewBox')?.split(' ')[3]
    })
    expect(new Set(rooms).size).toBe(1)
  })

  it('says nothing of stories where there is only one', () => {
    show(drawn(WALL_SCENE, 'previewed', { id: 'one' }))
    expect(screen.queryByTestId('cad-story-tabs')).toBeNull()
    expect(notDrawn()).toBeNull()
  })
})
