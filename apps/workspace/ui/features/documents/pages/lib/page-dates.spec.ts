import { describe, expect, it } from 'vitest'
import { datesFor } from './page-dates'

const WEDNESDAY = '2026-12-23'
const days = (typed: string, locale: 'de' | 'en' = 'de', today = WEDNESDAY): string[] => datesFor(typed, locale, today).map(({ day }) => day)
const texts = (typed: string, locale: 'de' | 'en' = 'de'): string[] => datesFor(typed, locale, WEDNESDAY).map(({ text }) => text)

describe('a day named by where it lies from today', () => {
  it('is today and tomorrow before anything is typed', () => {
    expect(datesFor('', 'de', WEDNESDAY)).toEqual([
      { day: '2026-12-23', name: 'Heute', hint: '23. Dezember 2026', text: '23. Dezember 2026' },
      { day: '2026-12-24', name: 'Morgen', hint: '24. Dezember 2026', text: '24. Dezember 2026' },
    ])
  })

  it.each([
    ['heute', '2026-12-23'],
    ['mor', '2026-12-24'],
    ['übermorgen', '2026-12-25'],
    ['ubermorgen', '2026-12-25'],
    ['Gestern', '2026-12-22'],
    ['vorgestern', '2026-12-21'],
    ['tomorrow', '2026-12-24'],
    ['yesterday', '2026-12-22'],
  ])('reads %s in either language', (typed, day) => {
    expect(days(typed)).toEqual([day])
    expect(days(typed, 'en')).toEqual([day])
  })

  it('is shown in the language of the app', () => {
    expect(datesFor('übermorgen', 'en', WEDNESDAY)).toEqual([{ day: '2026-12-25', name: 'In 2 days', hint: 'December 25, 2026', text: 'December 25, 2026' }])
    expect(datesFor('yesterday', 'de', WEDNESDAY)[0]?.name).toBe('Gestern')
  })
})

describe('a weekday', () => {
  it('is the coming one and the one after it', () => {
    expect(datesFor('montag', 'de', WEDNESDAY)).toEqual([
      { day: '2026-12-28', name: 'Montag, 28. Dezember 2026', hint: 'in 5 Tagen', text: '28. Dezember 2026' },
      { day: '2027-01-04', name: 'Montag, 4. Januar 2027', hint: 'in 12 Tagen', text: '4. Januar 2027' },
    ])
    expect(days('monday')).toEqual(days('montag'))
    expect(texts('monday', 'en')).toEqual(['December 28, 2026', 'January 4, 2027'])
  })

  it('is today when it is that day, and a week later when the next one is asked for', () => {
    expect(days('mittwoch')).toEqual(['2026-12-23', '2026-12-30'])
    expect(days('nächsten mittwoch')).toEqual(['2026-12-30', '2027-01-06'])
  })

  it.each([
    ['nächsten montag', ['2026-12-28', '2027-01-04']],
    ['next monday', ['2026-12-28', '2027-01-04']],
    ['letzten freitag', ['2026-12-18']],
    ['last friday', ['2026-12-18']],
    ['letzten mittwoch', ['2026-12-16']],
    ['diesen freitag', ['2026-12-25']],
    ['Mo.', ['2026-12-28', '2027-01-04']],
    ['donn', ['2026-12-24']],
  ])('is found by %s', (typed, expected) => {
    expect(days(typed)).toEqual(expected)
  })
})

describe('a date', () => {
  it.each([
    ['15.1.', ['2027-01-15', '2026-01-15']],
    ['15.1', ['2027-01-15', '2026-01-15']],
    ['15. 1. 2027', ['2027-01-15']],
    ['15.1.2027', ['2027-01-15']],
    ['15.1.27', ['2027-01-15']],
    ['2027-01-15', ['2027-01-15']],
    ['24.12.', ['2026-12-24']],
    ['15. Jänner', ['2027-01-15', '2026-01-15']],
    ['15. Januar', ['2027-01-15', '2026-01-15']],
    ['15. Jänner 2028', ['2028-01-15']],
    ['jan 15', ['2027-01-15', '2026-01-15']],
    ['15 jan', ['2027-01-15', '2026-01-15']],
    ['January 15, 2027', ['2027-01-15']],
    ['3. März', ['2027-03-03', '2026-03-03']],
    ['march 3', ['2027-03-03', '2026-03-03']],
    ['29.2.', ['2028-02-29']],
    ['29. Februar', ['2028-02-29']],
  ])('is read out of %s in either language', (typed, expected) => {
    expect(days(typed)).toEqual(expected)
    expect(days(typed, 'en')).toEqual(expected)
  })

  it('keeps the name of the month the person used', () => {
    expect(texts('15. Jänner')).toEqual(['15. Jänner 2027', '15. Jänner 2026'])
    expect(texts('15. Januar')).toEqual(['15. Januar 2027', '15. Januar 2026'])
    expect(texts('january 15')).toEqual(['15. Januar 2027', '15. Januar 2026'])
    expect(texts('15. Jänner', 'en')).toEqual(['January 15, 2027', 'January 15, 2026'])
  })

  it('says how far it is only while that helps', () => {
    expect(datesFor('15.1.', 'de', WEDNESDAY).map(({ hint }) => hint)).toEqual(['in 23 Tagen', null])
  })
})

it.each(['anna', 'Baustellenbesprechung 7', '31.2.', '45.1.', '2', '15', '240512', '1-2', 'Haus 3', '3. OG', 'Dachgeschoss 12 Süd', 'mai', 'im', 'to', 'jeden montag'])('takes %s for no date', (typed) => {
  expect(days(typed)).toEqual([])
})
