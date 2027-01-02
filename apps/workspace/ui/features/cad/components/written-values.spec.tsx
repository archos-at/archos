import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { change } from '@/app/dev/_fixtures/cad'
import { I18nProvider } from '@/i18n'
import { WrittenValues } from './written-values'

const [row] = change('previewed').changes
const fields = (steps: readonly (readonly [field: string, before: string | null, after: string])[], total = steps.length): string[] => {
  const rows = steps.map(([field, before, after], at) => ({ ...row, guid: `g${at}`, field, before, after }))
  const { unmount } = render(
    <I18nProvider initialLocale="de">
      <WrittenValues rows={rows} total={total} />
    </I18nProvider>
  )
  const said = [...within(screen.getByTestId('cad-written-fields')).getByLabelText('Geänderte Werte').children].map(({ children }) =>
    [...children].map((part) => [...(part.querySelectorAll('li').length > 0 ? part.querySelectorAll('li') : [part])].map(({ textContent }) => textContent).join(' | ')).join(' # ').replaceAll('\u00A0', ' ')
  )
  unmount()
  return said
}

it('sets the value all of them get beside the name, once, and what stood there below', () => {
  expect(fields([['Klasse', 'EI 60', 'EI 90'], ['Klasse', 'EI 60', 'EI 90'], ['Klasse', null, 'EI 90']])).toEqual(['Klasse # EI 90 # bisher 2 × EI 60, 1 × leer'])
})

it('tells one step in one line, and of how many elements it speaks', () => {
  expect(fields([['Klasse', 'A', 'B'], ['Klasse', 'A', 'B']])).toEqual(['Klasse # A → B'])
  expect(fields([['Klasse', 'A', 'B'], ['Name', 'x', 'y']], 2)).toEqual(['Klasse (1 von 2) # A → B', 'Name (1 von 2) # x → y'])
})

it('lists the old values beside what each becomes, and counts those it does not show', () => {
  expect(fields([1, 2, 3, 4, 5, 6].map((at) => ['Nummer', `T-${at}`, `T${at}`] as const))).toEqual(['Nummer # T-1→T1 | T-2→T2 | T-3→T3 | T-4→T4 | 2 weitere mit anderen Werten'])
  expect(fields([['Schall', null, '37 dB'], ['Schall', null, '37 dB'], ['Schall', '32 dB', '37 dB'], ['Schall', '32 dB', '42 dB']])).toEqual(['Schall # 2 × leer, 1 × 32 dB→37 dB | 1 × 32 dB→42 dB'])
})
