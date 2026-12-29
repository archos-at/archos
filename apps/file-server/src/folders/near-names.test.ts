import { expect, test } from 'vitest'
import { mayMean } from './near-names.ts'

test.each([
  ['99_Inter', '99_Intern'],
  ['Honrar', 'Honorar'],
  ['intern', '99_Intern'],
  ['Buero', 'Büro-Notizen'],
])('“%s” may mean “%s”', (written, name) => expect(mayMean(written, name)).toBe(true))

test.each([
  ['Personal', 'Protokolle'],
  ['alt', 'Fotos'],
  ['EG', 'Belege'],
])('“%s” does not mean “%s”', (written, name) => expect(mayMean(written, name)).toBe(false))
