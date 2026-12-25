import { expect, it } from 'vitest'
import { holdingAlongside, MOST_ALONGSIDE, type Holding } from './alongside'

const holds = (number: number, statement: string, folder: string | null = null): Holding => ({ id: `h${number}`, number, statement, folder, appliesTo: null })
const near = (statement: string, holding: readonly Holding[], { folder = null, replaces = [] }: { folder?: string | null; replaces?: string[] } = {}) =>
  holdingAlongside([{ id: 'w', statement, folder, replaces }], holding).get('w')!.map(({ id }) => id)

it('names what holds for the same folder or in nearly the same words, the nearest first', () => {
  const holding = [holds(1, 'Attika Haus A und B 1,10 m', 'Dach'), holds(2, 'Flachdach extensiv begrünt', 'Dach'), holds(3, 'Attikahöhe Haus B: 1,10 m'), holds(4, 'Türen in Eiche', 'Innenausbau')]
  expect(near('Attika Haus B 1,00 m', holding, { folder: 'Dach' })).toEqual(['h1', 'h3', 'h2'])
  expect(near('Attika Haus B 1,00 m', holding)).toEqual(['h1', 'h3'])
})

it('leaves out what it takes the place of, and what it has nothing to do with', () => {
  const holding = [holds(1, 'Fensterfarbe außen RAL 7016', 'Fenster'), holds(2, 'Aufzug wird 2027 bestellt')]
  expect(near('Fensterfarbe außen RAL 8014', holding, { replaces: ['h1'] })).toEqual([])
  expect(near('Fensterfarbe außen RAL 8014', holding)).toEqual(['h1'])
})

it('names no more than a person reads before answering', () => {
  expect(near('Putz', Array.from({ length: 9 }, (_, at) => holds(at, `Fassade ${at}`, 'Fassade')), { folder: 'Fassade' })).toHaveLength(MOST_ALONGSIDE)
})
