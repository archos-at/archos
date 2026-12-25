import { useState, type FormEvent, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

import { I18nProvider, type Locale } from '@/i18n'
import { render, screen } from '@/test-utils'
import { DateInput, datePattern, everyFieldReads, formatDateValue, maskDateDraft, readDateText } from './date-input'

const TODAY = '2026-12-22'
const read = (text: string, locale = 'de') => readDateText(text, locale, { year: 'next', today: TODAY })
const renderGerman = (ui: ReactElement) => render(<I18nProvider initialLocale="de" fixedLocale>{ui}</I18nProvider>)

describe('DateInput', () => {
  it('writes and reads a day the way the locale does', () => {
    expect(formatDateValue('2026-10-27', 'de')).toBe('27.10.2026')
    expect(formatDateValue('2026-10-27', 'en-US')).toBe('10/27/2026')
    expect(read('27.10.2026')).toEqual({ day: '2026-10-27' })
    expect(read('1.2.26')).toEqual({ day: '2026-02-01' })
    expect(read('10/27/2026', 'en-US')).toEqual({ day: '2026-10-27' })
    expect(read('2027-01-15')).toEqual({ day: '2027-01-15' })
    expect(read('')).toEqual({ day: '' })
  })

  it.each([
    ['24.12.', '2026-12-24'],
    ['24.12', '2026-12-24'],
    ['22.12.', TODAY],
    ['21.12.', '2027-12-21'],
    ['1.2.', '2027-02-01'],
    ['29.2.', '2028-02-29'],
  ])('reads %s, typed without a year, as the next such day', (typed, day) => {
    expect(read(typed)).toEqual({ day })
  })

  it('asks for the year where the next such day would be a guess', () => {
    expect(readDateText('24.12.', 'de', { today: TODAY })).toEqual({ problem: 'noYear' })
  })

  it.each([
    ['31.02.2027', 'noSuchDay'],
    ['32.13.2026', 'noSuchDay'],
    ['29.02.2027', 'noSuchDay'],
    ['31.02.', 'noSuchDay'],
    ['2026', 'notADate'],
    ['24.12.202', 'notADate'],
    ['Freitag', 'notADate'],
    ['24.12.2026 oder 3.1.2027', 'notADate'],
  ])('says why %s is no day', (typed, problem) => {
    expect(read(typed)).toEqual({ problem })
  })

  it('names the parts in the reader’s words, shows the day it understood and keeps the focus', async () => {
    const seen = vi.fn()
    function Holder() {
      const [value, setValue] = useState('')
      return <DateInput value={value} year="next" onChange={(day) => { seen(day); setValue(day) }} aria-label="Frist" />
    }
    renderGerman(<Holder />)
    const field = screen.getByRole('textbox', { name: 'Frist' })
    expect(field).toHaveAttribute('placeholder', 'TT.MM.JJJJ')
    await userEvent.type(field, '24.12.{Enter}')
    expect(seen).toHaveBeenCalledTimes(1)
    const [day] = seen.mock.calls[0] as [string]
    expect(day).toMatch(/^\d{4}-12-24$/)
    expect(field).toHaveValue(`24.12.${day.slice(0, 4)}`)
    expect(field).toHaveFocus()
  })

  it('says at the field that a day does not exist, or lies past the bound, and sends nothing', async () => {
    const onChange = vi.fn()
    renderGerman(<DateInput value="" onChange={onChange} aria-label="Bis" min="2026-10-01" />)
    const field = screen.getByRole('textbox', { name: 'Bis' })
    await userEvent.type(field, '31.02.2026{Enter}')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription('Den 31.02.2026 gibt es nicht. Bitte prüfen Sie Tag und Monat.')
    await userEvent.clear(field)
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.type(field, '01.09.2026{Enter}')
    expect(field).toHaveAccessibleDescription('Frühestens der 01.10.2026 ist möglich.')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps a stored day that lies past the bound', () => {
    renderGerman(<form aria-label="f"><DateInput value="2026-01-05" min="2026-10-01" onChange={vi.fn()} /></form>)
    expect(everyFieldReads(screen.getByRole('form'))).toBe(true)
  })

  it('puts the day back when a required field is emptied', async () => {
    const onChange = vi.fn()
    renderGerman(<DateInput value="2026-10-27" required onChange={onChange} aria-label="Eingereicht" />)
    const field = screen.getByRole('textbox')
    await userEvent.clear(field)
    await userEvent.tab()
    expect(field).toHaveValue('27.10.2026')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('stops the form around it while its text is no date', async () => {
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault())
    renderGerman(
      <form onSubmit={onSubmit}>
        <DateInput value="" onChange={vi.fn()} aria-label="Frist" />
        <button type="submit">Senden</button>
      </form>
    )
    await userEvent.type(screen.getByRole('textbox'), '32.13.2026')
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Den 32.13.2026 gibt es nicht.')
    await userEvent.clear(screen.getByRole('textbox'))
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('puts the separators in as the reader types, and reads digits typed without them', async () => {
    const onChange = vi.fn()
    renderGerman(<DateInput value="" onChange={onChange} aria-label="Von" />)
    const field = screen.getByRole('textbox', { name: 'Von' })
    await userEvent.type(field, '27102026')
    expect(field).toHaveValue('27.10.2026')
    await userEvent.type(field, '{Enter}')
    expect(onChange).toHaveBeenCalledWith('2026-10-27')
    expect(read('27102026', 'de')).toEqual({ day: '2026-10-27' })
    expect(read('10272026', 'en-US')).toEqual({ day: '2026-10-27' })
    expect(read('271026', 'de')).toEqual({ day: '2026-10-27' })
  })

  it('never doubles a separator the reader types too, and leaves a paste or a short part as typed', async () => {
    const de = datePattern('de')
    expect(maskDateDraft('27.', '27..', de)).toBe('27.')
    expect(maskDateDraft('1', '1.', de)).toBe('1.')
    expect(maskDateDraft('', '1.2.26', de)).toBe('1.2.26')
    expect(maskDateDraft('27.10.202', '27.10.2026', de)).toBe('27.10.2026')
    expect(maskDateDraft('10/2', '10/27', datePattern('en-US'))).toBe('10/27/')
    const onChange = vi.fn()
    renderGerman(<DateInput value="" onChange={onChange} aria-label="Bis" />)
    const field = screen.getByRole('textbox', { name: 'Bis' })
    await userEvent.type(field, '14.10.2026')
    expect(field).toHaveValue('14.10.2026')
  })

  it.each([
    ['2026-12-24', 'en', { day: '2026-12-24' }],
    ['24.12.2026', 'en', { day: '2026-12-24' }],
    ['24.12.', 'en', { day: '2026-12-24' }],
    ['24.12.26', 'en', { day: '2026-12-24' }],
    ['31.02.2027', 'en', { problem: 'noSuchDay' }],
    ['12/24', 'en', { day: '2026-12-24' }],
    ['02/31/2027', 'en', { problem: 'noSuchDay' }],
    ['2026-12-24', 'de', { day: '2026-12-24' }],
  ])('reads %s in %s by the way it is written', (typed, locale, reading) => {
    expect(read(typed, locale)).toEqual(reading)
  })

  it.each<[string, Locale]>([
    ['2026-12-24', 'en'],
    ['24.12.2026', 'en'],
    ['24.12.', 'en'],
    ['31.02.2027', 'en'],
    ['2026-12-24', 'de'],
    ['24/12/2026', 'de'],
  ])('lays no separator of its own over the one the reader types in %s (%s)', async (typed, locale) => {
    render(<I18nProvider initialLocale={locale} fixedLocale><DateInput value="" onChange={vi.fn()} aria-label="Due" /></I18nProvider>)
    const field = screen.getByRole('textbox', { name: 'Due' })
    await userEvent.type(field, typed)
    expect(field).toHaveValue(typed)
  })

  it('still puts the locale separator in while only digits are typed', () => {
    const en = datePattern('en')
    expect(maskDateDraft('1', '12', en)).toBe('12/')
    expect(maskDateDraft('12/', '12/.', en)).toBe('12.')
    expect(maskDateDraft('20/26/', '20/26/-', en)).toBe('2026-')
    expect(maskDateDraft('24.1', '24.12', en)).toBe('24.12')
  })
})
