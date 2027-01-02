import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { change } from '@/app/dev/_fixtures/cad'
import { I18nProvider } from '@/i18n'
import type { CadChangeRow, CadUnrehearsed } from '@/lib/cad/wire'
import type { ChangeOnCard } from '../lib/change-decision'
import { keptTogether } from '../lib/values'
import { ChangeBody } from './change-body'

const NOTE = 'Die Klassifizierung „ÖNORM alt“ wird gelöscht.'
const row = (over: Partial<CadChangeRow>): CadChangeRow => ({ guid: null, type: null, elementId: null, story: null, action: 'modify', field: null, before: null, after: null, ...over })
const open = (note: string): CadUnrehearsed => ({ step: 0, command: 'any', note, reason: '' })
const card = (status: 'previewed' | 'applied', over: Partial<ChangeOnCard>): string => {
  render(
    <I18nProvider initialLocale="de">
      <ChangeBody change={change(status, { title: 'Aufräumen', ...over })} />
    </I18nProvider>
  )
  return screen.getByTestId('cad-change').textContent
}

describe('a change no picture can show', () => {
  it('says what goes, in the sentence of its step, although Archicad tried it out', () => {
    expect(card('previewed', { changes: [row({ action: 'delete', field: NOTE })] })).toContain(keptTogether(NOTE))
  })

  it('says so again once it ran', () => {
    expect(card('applied', { changes: [row({ action: 'delete', field: NOTE })], outcome: { verified: 1, unverified: 0, undoName: '', answered: 1 } })).toContain(keptTogether(NOTE))
  })

  it('never shows the name of a command in place of a sentence', () => {
    expect(card('previewed', { changes: [row({ action: 'delete', field: 'DeleteClassificationSystems' })] })).not.toContain('DeleteClassificationSystems')
  })

  it.each([
    [34, 'Geschoss Dachgeschoss mit 34 Elementen'],
    [1, 'Geschoss Dachgeschoss mit 1 Element'],
    [0, 'Geschoss Dachgeschoss ohne Elemente'],
  ])('names a story that goes with the %i elements on it', (elements, told) => {
    const gone = card('previewed', { changes: [row({ type: 'Story', elementId: 'Dachgeschoss', action: 'delete', before: { elements } })] })
    expect(gone).toContain(keptTogether(`Wird gelöscht: ${told}`))
  })

  it('names what is new', () => {
    expect(card('previewed', { changes: [row({ type: 'Layer', elementId: 'Möblierung', action: 'create' })] })).toContain(keptTogether('Kommt neu dazu: Ebene Möblierung'))
  })

  it('counts nothing that has no word', () => {
    expect(card('applied', { changes: [row({ type: 'AddOnViewpoint', action: 'create' })], outcome: { verified: 1, unverified: 0, undoName: '' } })).not.toMatch(/Element|AddOnViewpoint/)
  })
})

describe('what a change writes', () => {
  const stair = (field: string, before: unknown, after: unknown): CadChangeRow => row({ guid: 'stair', type: 'Stair', elementId: 'ST-01', story: 0, field, before, after })

  it('names the measures of a stair apart', () => {
    const told = card('previewed', { changes: [stair('flightWidth', 1.1, 1.2), stair('stepNum', 17, 18)] })
    expect(told).toMatch(/Laufbreite.*1,10.*1,20/)
    expect(told).toMatch(/Anzahl der Steigungen.*17.*18/)
  })

  it('never takes two settings without a word for one', () => {
    card('previewed', { changes: [stair('fixPoint', 3, 4), stair('numberingType', 1, 2)] })
    expect(screen.getAllByText('weitere Einstellung')).toHaveLength(2)
  })

  it('says a step that could not be tried out once', () => {
    const note = 'Die Treppe wird neu aufgebaut.'
    const told = card('previewed', { changes: [stair(note, null, null)], rehearsed: false, unrehearsed: [open(note)] })
    expect(told.split(keptTogether(note))).toHaveLength(2)
  })

  it('does not announce a step beside “nothing to change”', () => {
    const note = 'Die Tür wird breiter.'
    expect(card('previewed', { changes: [], rehearsed: false, unrehearsed: [open(note)] })).not.toContain(keptTogether(note))
  })
})
