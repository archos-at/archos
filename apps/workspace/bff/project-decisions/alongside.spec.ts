import { expect, it } from 'vitest'
import { holdingAlongside, MOST_ALONGSIDE, type Holding } from './alongside'

const holds = (number: number, statement: string, folder: string | null = null): Holding => ({ id: `h${number}`, number, statement, folder, appliesTo: null })
const near = (statement: string, holding: readonly Holding[], { folder = null, replaces = [], folderAlone }: { folder?: string | null; replaces?: string[]; folderAlone?: boolean } = {}) =>
  holdingAlongside([{ id: 'w', statement, folder, replaces }], holding, { folderAlone }).get('w')!.map(({ id }) => id)

it('names what holds in nearly the same words, the nearest first, and the rest of the folder only where nothing else is near', () => {
  const holding = [holds(1, 'Attika Haus A und B 1,10 m', 'Dach'), holds(2, 'Flachdach extensiv begrünt', 'Dach'), holds(3, 'Attikahöhe Haus B: 1,10 m'), holds(4, 'Türen in Eiche', 'Innenausbau')]
  expect(near('Attika Haus B 1,00 m', holding, { folder: 'Dach' })).toEqual(['h1', 'h3'])
  expect(near('Gauben entfallen', holding, { folder: 'Dach' })).toEqual(['h2', 'h1'])
  expect(near('Gauben entfallen', holding, { folder: 'Dach', replaces: ['h2'] })).toEqual([])
  expect(near('Attika Haus B 1,00 m', holding)).toEqual(['h1', 'h3'])
})

it('can leave out what only lies in the same folder, and still names there what shares a word', () => {
  const doors = [holds(1, 'Alle Türen im Kindergarten in Buche massiv', 'Türen'), holds(2, 'Panikstange am Ausgang', 'Türen')]
  expect(near('Innentüren weiß lackiert statt furniert.', doors)).toEqual([])
  expect(near('Innentüren weiß lackiert statt furniert.', doors, { folder: 'Türen', folderAlone: false })).toEqual(['h1'])
  expect(near('Beschläge aus Edelstahl', doors, { folder: 'Türen', folderAlone: false })).toEqual([])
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

it('keeps room for its own folder beside one from elsewhere, or a boiler and the heat pump that ends it both hold', () => {
  const holding = [holds(1, 'Gaskessel bleibt.', 'Heizung'), holds(2, 'Heizkörper in den Zimmern.', 'Heizung'), holds(3, 'Mühlbach bleibt offen.', 'Außenanlagen')]
  expect(near('Wir nehmen eine Wärmepumpe mit Wasser aus dem Mühlbach.', holding, { folder: 'Heizung' })).toEqual(['h2', 'h1', 'h3'])
  const full = [...holding, holds(4, 'Kamin wird saniert.', 'Heizung')]
  expect(near('Wir nehmen eine Wärmepumpe mit Wasser aus dem Mühlbach.', full, { folder: 'Heizung' })).toContain('h3')
})

it('leaves out another folder that shares one word, where its own folder knows the matter', () => {
  const holding = [holds(1, 'Zaun Pausenhof 1,20 m', 'Außenanlagen'), holds(2, 'Briefkasten im Zaun'), holds(3, 'Zaun Pausenhof bleibt grün')]
  expect(near('Zaun Pausenhof 1,40 m', holding, { folder: 'Außenanlagen' })).toEqual(['h1', 'h3'])
  expect(near('Zaun 1,40 m', holding)).toContain('h2')
})

it.each([
  ['Der Müllraum kommt in den Keller', 'Müllraum im Erdgeschoß neben dem Eingang'],
  ['Der Handlauf ist aus Holz', 'Handlauf Edelstahl, geschliffen'],
  ['Die Fenster werden in Kunststoff ausgeführt', 'Fenster in Holz-Alu'],
])('gives an opening article no weight: %s', (statement, contradicted) => {
  expect(near(statement, [holds(1, contradicted), holds(2, 'Der Aufzug hält in jedem Geschoß'), holds(3, 'Die Fassade wird verputzt')])).toEqual(['h1'])
})

it('compares two words once however long the log is, or this would never finish', () => {
  const word = (kind: string, at: number) => `${kind}${Array.from(String(at), (digit) => 'abcdefghij'[Number(digit)]).join('')}`
  const made = (at: number) => [word('Bau', at % 997), word('Werk', at % 613), word('Stelle', at % 401), word('Farbe', at % 811)].join(' ')
  const holding = Array.from({ length: 30_000 }, (_, at) => holds(at, made(at)))
  const waiting = Array.from({ length: 3_000 }, (_, at) => ({ id: `w${at}`, statement: made(at * 7), folder: null, replaces: [] }))
  expect(holdingAlongside(waiting, holding).get('w1')![0]!.statement).toBe(made(7))
})

it('reads a sentence without capitals as well', () => {
  expect(near('wooden railing', [holds(1, 'railing in galvanised steel'), holds(2, 'playground between the houses')])).toEqual(['h1'])
})
