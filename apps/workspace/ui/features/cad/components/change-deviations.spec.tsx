import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { drawn } from '@/app/dev/_fixtures/cad'
import { DOOR_SCENE, WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { I18nProvider } from '@/i18n'
import type { CadChangeRow } from '@/lib/cad/wire'
import type { ChangeOnCard } from '../lib/change-decision'
import { takenOf } from '../lib/deviations'
import { ChangeBody } from './change-body'
import { ChangeDeviations } from './change-deviations'

const show = (outcome: Partial<NonNullable<ChangeOnCard['outcome']>>) =>
  render(
    <I18nProvider initialLocale="de">
      <ChangeDeviations change={drawn(DOOR_SCENE, 'applied', { outcome: { verified: 1, unverified: 0, undoName: '', ...outcome } })} />
    </I18nProvider>
  )
const plain = (text: string | null) => text?.replaceAll('\u00A0', ' ')
const items = (testId: string) => within(screen.getByTestId(testId)).getAllByRole('listitem').map(({ textContent }) => plain(textContent))
const door = (at: number, found: unknown) => ({ guid: `d-${at}`, type: 'Door', elementId: `T-${at}`, story: 0, action: 'set' as const, field: 'Brandschutz/Feuerwiderstand', before: 'EI2 30-C', after: 'EI 90', found })
const other = (action: CadChangeRow['action'], type: string, elementId: string, field: string | null = null, before: unknown = null, after: unknown = null) =>
  ({ guid: elementId, type, elementId, story: 0, action, field, before, after }) as CadChangeRow

describe('where an applied change went otherwise than agreed', () => {
  it('names the element, what Archicad shows and what was asked for', () => {
    show({ unverified: 1, notConfirmed: [door(24, 'EI2 30-C')] })
    expect(items('cad-reads-differently')).toEqual(['Tür T-24, Brandschutz/Feuerwiderstand: EI2 30-C statt EI 90'])
    expect(screen.queryByText(/ließ sich nicht/)).toBeNull()
  })

  it('says of a value nobody could read back that it is not confirmed, never that it is something else', () => {
    show({ unverified: 1, notConfirmed: [door(21, null)] })
    expect(screen.queryByTestId('cad-reads-differently')).toBeNull()
    expect(items('cad-not-confirmed')).toEqual(['Tür T-21: Brandschutz/Feuerwiderstand sollte EI 90 sein'])
  })

  it('tells what is alike in one line, with three names and how many more', () => {
    show({ unverified: 5, notConfirmed: [1, 2, 3, 4, 5].map((at) => door(at, 'EI2 30-C')) })
    expect(items('cad-reads-differently')).toEqual(['5 Türen (T-1, T-2, T-3 und 2 weitere), Brandschutz/Feuerwiderstand: EI2 30-C statt EI 90'])
  })

  it('says of each thing that changed unannounced whether it is new, gone or another value', () => {
    show({ alsoChanged: [other('create', 'Wall', 'W-neu'), other('modify', 'Wall', 'W-25', 'offset', 0, 0.1), other('delete', 'Zone', 'R-21')] })
    const told = items('cad-also-changed')
    expect(told[0]).toBe('Wand W-neu angelegt')
    expect(told[1]).toBe('Wand W-25, Lage: um 10 cm verschoben')
    expect(told[2]).toBe('Raum R-21 gelöscht')
  })

  it('counts the values that were not confirmed and not named, and never says them twice', () => {
    show({ unverified: 4, notConfirmed: [door(1, 'x')], missed: [{ guid: null, field: null, message: 'no', note: 'Ein Ordner.' }] })
    expect(plain(screen.getByTestId('cad-not-done').textContent)).toBe('Nicht ausgeführt:Ein Ordner.')
    expect(screen.getByText(/^2 Werte ließen sich nicht bestätigen/)).toBeTruthy()
  })

  it('rings in the picture only what went otherwise, and nothing that went as agreed', () => {
    const rings = (alsoChanged: CadChangeRow[]): number => {
      const change = drawn(WALL_SCENE, 'applied', { outcome: { verified: 15, unverified: 0, undoName: '', alsoChanged } })
      const { unmount } = render(
        <I18nProvider initialLocale="de">
          <ChangeBody change={change} />
        </I18nProvider>
      )
      const found = screen.queryAllByTestId('cad-plan-unconfirmed').length
      unmount()
      return found
    }
    expect(rings([])).toBe(0)
    const [{ guid }] = WALL_SCENE.picture.plan.shapes.filter((shape) => shape.role === 'context' && shape.guid)
    expect(rings([{ ...other('modify', 'Wall', 'W-25', 'offset', 0, 0.1), guid }])).toBe(1)
  })

  it('calls a door in the list what the plan calls it: by its number now', () => {
    const [renamed, kept] = DOOR_SCENE.changes
    const outcome = { verified: 11, unverified: 2, undoName: '', notConfirmed: [{ ...renamed, field: 'Feuerwiderstand', before: 'EI 30', after: 'EI 90', found: 'EI 30' }, { ...kept, found: null }] }
    render(
      <I18nProvider initialLocale="de">
        <ChangeBody change={drawn(DOOR_SCENE, 'applied', { outcome })} />
      </I18nProvider>
    )
    expect(items('cad-reads-differently')).toEqual([`Tür ${renamed.after}, Feuerwiderstand: EI 30 statt EI 90`])
    expect(items('cad-not-confirmed')).toEqual([`Tür ${kept.before}: Element-ID sollte ${kept.after} sein`])
    const written = [...screen.getByTestId('cad-story-plan').querySelectorAll('tspan')].map(({ textContent }) => textContent)
    expect(written).toContain(renamed.after)
    expect(written).toContain(kept.before)
    expect(written).not.toContain(kept.after)
    expect(screen.getAllByRole('status')[0].textContent).toBe('10 von 12 Türen übernommen')
  })

  it('tells two lengths apart that would look the same once rounded', () => {
    show({ unverified: 1, notConfirmed: [{ ...door(3, 0.38004), field: 'thickness', before: 0.25, after: 0.38 }] })
    const [line] = items('cad-reads-differently')
    const [, found, after] = /: (.+) statt (.+)$/.exec(line ?? '') ?? []
    expect(found).toBeTruthy()
    expect(found).not.toBe(after)
  })

  it('puts what nobody announced before everything else, and into the headline', () => {
    const outcome = { verified: 12, unverified: 1, undoName: '', notConfirmed: [door(1, 'x')], alsoChanged: [other('modify', 'Wall', 'W-25', 'offset', 0, 0.1)] }
    render(
      <I18nProvider initialLocale="de">
        <ChangeBody change={drawn(DOOR_SCENE, 'applied', { outcome })} />
      </I18nProvider>
    )
    expect(screen.getByTestId('cad-deviations').firstElementChild?.getAttribute('data-testid')).toBe('cad-also-changed')
    expect(screen.getAllByRole('status')[0].textContent).toMatch(/, 1 Element unangekündigt geändert$/)
  })

  it('marks a wall nobody announced where it stands in the plan', () => {
    const wall = DOOR_SCENE.picture?.plan?.shapes.find(({ type, role, guid }) => type === 'Wall' && role === 'context' && guid)
    const scene = (alsoChanged: CadChangeRow[]) => (
      <I18nProvider initialLocale="de">
        <ChangeBody change={drawn(DOOR_SCENE, 'applied', { outcome: { verified: 12, unverified: 0, undoName: '', alsoChanged } })} />
      </I18nProvider>
    )
    const marked = () => document.querySelectorAll('[data-testid="cad-story-plan"] .text-warning').length
    const { rerender } = render(scene([]))
    expect(marked()).toBe(0)
    rerender(scene([other('modify', 'Wall', wall?.guid ?? '', 'offset', 0, 0.1)]))
    expect(marked()).toBeGreaterThan(0)
  })

  it('is empty where everything went as agreed', () => {
    show({})
    expect(screen.getByTestId('cad-deviations').childElementCount).toBe(0)
  })
})

describe('a change that makes an entry of the project, which has no guid', () => {
  const made = { guid: null, type: 'Composite', elementId: 'AW 38', story: null, action: 'create', field: null, before: null, after: null, kept: true } as CadChangeRow
  const headline = (outcome: Partial<NonNullable<ChangeOnCard['outcome']>>, changes = [made]) => {
    const change = { ...drawn(DOOR_SCENE, 'applied', { outcome: { verified: 1, unverified: 0, undoName: '', ...outcome } }), title: 'Aufbau anlegen', changes }
    render(
      <I18nProvider initialLocale="de">
        <ChangeBody change={change} />
      </I18nProvider>
    )
    return screen.getAllByRole('status')[0].textContent
  }

  it('is done once it is made, whether the connector counts or not', () => {
    expect(headline({ elements: 1, confirmedElements: 1 })).toBe('Fertig, 1 Mehrschichtaufbau')
  })
  it('is done without a count from an older connector', () => {
    expect(headline({})).toBe('Fertig, 1 Mehrschichtaufbau')
  })
  it('is not done where it could not be made', () => {
    expect(headline({ verified: 0, unverified: 1, elements: 1, confirmedElements: 0, notConfirmed: [{ ...made, found: null }] })).toBe('0 von 1 Mehrschichtaufbau übernommen')
  })
  it('is not called finished beside the doors that took it', () => {
    expect(headline({ unverified: 1, notConfirmed: [{ ...made, found: null }] }, [made, ...DOOR_SCENE.changes])).toBe('Übernommen, aber nicht alles bestätigt')
  })
})

describe('which elements took the change', () => {
  const [first, second] = DOOR_SCENE.changes
  const taken = (outcome: Partial<NonNullable<ChangeOnCard['outcome']>>) =>
    takenOf(drawn(DOOR_SCENE, 'applied', { outcome: { verified: 1, unverified: 0, undoName: '', ...outcome } }))

  it('is known where a step without an element failed beside a door that is named', () => {
    const missed = [{ guid: null, field: null, message: 'no', note: 'Ein Ordner.' }]
    const { not, known } = taken({ unverified: 2, missed, notConfirmed: [{ ...first, found: 'x' }] })
    expect([not.size, known]).toEqual([1, true])
  })

  it('is not known where a value failed and nobody says of which element', () => {
    expect(taken({ unverified: 1 }).known).toBe(false)
    expect(taken({ unverified: 1, notConfirmed: [{ ...second, found: null }], confirmedElements: 3 }).known).toBe(false)
  })
})
