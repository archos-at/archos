import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { drawn } from '@/app/dev/_fixtures/cad'
import { DOOR_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { I18nProvider } from '@/i18n'
import type { CadChangeRow } from '@/lib/cad/wire'
import type { ChangeOnCard } from '../lib/change-decision'
import { takenOf } from '../lib/deviations'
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
    expect(items('cad-not-confirmed')).toEqual(['Tür T-21, Brandschutz/Feuerwiderstand: EI 90'])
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
    expect(plain(screen.getByTestId('cad-not-done').textContent)).toBe('Nicht ausgeführt: Ein Ordner.')
    expect(screen.getByText(/^2 Werte ließen sich nicht bestätigen/)).toBeTruthy()
  })

  it('is empty where everything went as agreed', () => {
    show({})
    expect(screen.getByTestId('cad-deviations').childElementCount).toBe(0)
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
