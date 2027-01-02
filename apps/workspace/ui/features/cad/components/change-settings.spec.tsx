import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { change, SETTING_ROWS, SETTING_STEPS } from '@/app/dev/_fixtures/cad'
import { I18nProvider } from '@/i18n'
import { elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import { areUnlikeSettings } from '../lib/change-table'
import { ChangeBody } from './change-body'

const card = (changes: CadChangeRow[]): string => {
  render(
    <I18nProvider initialLocale="de">
      <ChangeBody change={change('previewed', { title: 'Einstellen', changes, rehearsed: false, unrehearsed: SETTING_STEPS })} />
    </I18nProvider>
  )
  return screen.getByTestId('cad-change').textContent.replaceAll('\u00A0', ' ')
}
const unknown: CadChangeRow = { ...SETTING_ROWS[0], field: 'someFlag', before: false, after: true }

describe('settings of the project', () => {
  it('stand under the name of their thing, before and after', () => {
    const told = card(SETTING_ROWS)
    expect(told).toMatch(/Geschoss 1\. Obergeschoss.*Höhe3,00 m → 2,80 m.*Layout 204 Schnitte.*Blattbreite841 mm → 1\.189 mm/)
    expect(told).toMatch(/Maßstab1:50 → 1:100.*Strichstärke0,18 mm → 0,25 mm/)
  })

  it('are not said again in a sentence', () => {
    expect(card(SETTING_ROWS)).not.toContain(SETTING_STEPS[3].note)
  })

  it('keep the sentence where a field has no word', () => {
    expect(card([...SETTING_ROWS, unknown])).toContain(SETTING_STEPS[3].note)
  })

  it('count once for each thing, however many of its fields change', () => {
    expect(elementsIn(SETTING_ROWS)).toBe(4)
    expect(elementsIn(SETTING_ROWS.slice(0, 2))).toBe(1)
  })

  it('are not called elements where they are of several kinds', () => {
    expect(areUnlikeSettings(SETTING_ROWS)).toBe(true)
    expect(areUnlikeSettings(SETTING_ROWS.slice(0, 2))).toBe(false)
  })
})
