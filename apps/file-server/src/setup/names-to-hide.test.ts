import { expect, test } from 'vitest'
import { chosenNames, namesToHide } from './names-to-hide.ts'
import { soundsPrivate } from './private-names.ts'

test('numbers and signs around a private name change nothing, another word does', () => {
  for (const name of ['99_Intern', 'INTERN', '03 Honorar', 'Lohn & Gehalt', '_Personal_', '10-Fees', 'Payroll 2024']) expect(soundsPrivate(name), name).toBe(true)
  for (const name of ['Internorm Fenster', 'Honorarkonsulat Umbau', 'Pläne', 'Personalwohnhaus', '2024', '']) expect(soundsPrivate(name), name).toBe(false)
})

const found = [
  { name: '01_Pläne', projects: 40 },
  { name: 'Projekte', projects: 3 },
  { name: '99_Intern', projects: 2 },
  { name: 'Honorar', projects: 1 },
  { name: 'Skizzen', projects: 1 },
]
const folders = [{ name: 'Projekte', path: '/srv/Projekte', saves: false }]

test('until somebody chooses, private names are ticked, even one that is there once; a single other name is not worth a line', () => {
  const names = namesToHide(found, { hidden: null, folders, complete: true })
  expect(names.first.map(({ name, ticked }) => [name, ticked])).toEqual([['99_Intern', true], ['Honorar', true]])
  expect(names.others.map(({ name }) => name)).toEqual(['01_Pläne'])
  expect(chosenNames(names)).toEqual(['99_Intern', 'Honorar'])
})

test('what somebody chose is kept: an unticked private name stays unticked, their own names join', () => {
  const names = namesToHide(found, { hidden: ['01_pläne', 'Modelle'], folders, complete: true })
  expect(names.first.map(({ name, ticked }) => [name, ticked])).toEqual([['01_Pläne', true], ['99_Intern', false], ['Honorar', false], ['Modelle', true]])
  expect(names.others).toEqual([])
})
