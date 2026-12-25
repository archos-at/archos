import { expect, it } from 'vitest'
import { holdingAlongside, MOST_ALONGSIDE, type Holding } from './alongside'

const holds = (number: number, statement: string, folder: string | null = null): Holding => ({ id: `h${number}`, number, statement, folder, appliesTo: null })
const near = (statement: string, holding: readonly Holding[], { folder = null, replaces = [] }: { folder?: string | null; replaces?: string[] } = {}) =>
  holdingAlongside([{ id: 'w', statement, folder, replaces }], holding).get('w')!.map(({ id }) => id)

it('names what holds in nearly the same words, the nearest first, and the rest of the folder only where nothing else is near', () => {
  const holding = [holds(1, 'Attika Haus A und B 1,10 m', 'Dach'), holds(2, 'Flachdach extensiv begrünt', 'Dach'), holds(3, 'Attikahöhe Haus B: 1,10 m'), holds(4, 'Türen in Eiche', 'Innenausbau')]
  expect(near('Attika Haus B 1,00 m', holding, { folder: 'Dach' })).toEqual(['h1', 'h3'])
  expect(near('Gauben entfallen', holding, { folder: 'Dach' })).toEqual(['h2', 'h1'])
  expect(near('Gauben entfallen', holding, { folder: 'Dach', replaces: ['h2'] })).toEqual([])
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

const RAILINGS = [
  holds(1, 'Geländer Stahl, verzinkt.', 'Geländer'),
  holds(2, 'Spielplatz zwischen Haus A und B.', 'Außenanlagen'),
  { ...holds(3, 'Geländer Haus B in Glas.', 'Geländer'), appliesTo: 'Haus B' },
  holds(4, 'Fassade Haus A und B Putz.', 'Fassade'),
  holds(5, 'Haus C wird erst 2028 gebaut.', 'Termine'),
]

it.each(['Geländer Holz', 'Haus C Geländer Holz. Nur C, A und B bleiben.', 'Geländer in Haus A in Aluminium', 'Geländer in Haus A, B und C in Aluminium.'])(
  'finds the railing that %s contradicts, wherever it was sorted',
  (statement) => {
    for (const folder of ['Geländer', 'Balkone', null]) expect(near(statement, RAILINGS, { folder })).toContain('h1')
    expect(near(statement, RAILINGS)).not.toContain('h2')
  }
)

it('names what holds for the whole project before what holds for another part', () => {
  expect(near('Geländer in Haus A in Aluminium', RAILINGS, { folder: 'Geländer' })).toEqual(['h1', 'h3'])
  const parts = ['B', 'C', 'D', 'E'].map((part, at) => ({ ...holds(at + 10, `Geländer Haus ${part} Glas`, 'Geländer'), appliesTo: `Haus ${part}` }))
  expect(near('Geländer in Haus A in Aluminium', [...RAILINGS, ...parts], { folder: 'Geländer' })[0]).toBe('h1')
})

it('finds a word inside a longer one of the same folder', () => {
  expect(near('Balkongeländer aus Holz', RAILINGS, { folder: 'Geländer' })).toEqual(['h3', 'h1'])
})

it('names one of the same folder even where another folder uses the same words', () => {
  const holding = [holds(1, 'Handlauf Stahl', 'Geländer'), holds(2, 'Pergola Lärche natur', 'Außenanlagen')]
  expect(near('Brüstung Lärche natur', holding, { folder: 'Geländer' })).toEqual(['h1', 'h2'])
})

it('leaves out another folder that shares one word, where its own folder knows the matter', () => {
  const holding = [holds(1, 'Zaun Pausenhof 1,20 m', 'Außenanlagen'), holds(2, 'Briefkasten im Zaun'), holds(3, 'Zaun Pausenhof bleibt grün')]
  expect(near('Zaun Pausenhof 1,40 m', holding, { folder: 'Außenanlagen' })).toEqual(['h1', 'h3'])
  expect(near('Zaun 1,40 m', holding)).toContain('h2')
})

it('reads a sentence without capitals as well', () => {
  expect(near('wooden railing', [holds(1, 'railing in galvanised steel'), holds(2, 'playground between the houses')])).toEqual(['h1'])
})
