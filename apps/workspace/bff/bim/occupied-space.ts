import type { BimElement } from './types'

const OCCUPIED_MARKERS = [
  'wohn',
  'schlaf',
  'kind',
  'büro',
  'buero',
  'ess',
  'küche',
  'kueche',
  'arbeits',
  'besprechung',
  'aufenthalt',
  'unterricht',
  'klasse',
  'seminar',
  'verkauf',
  'praxis',
  'ordination',
  'office',
  'kitchen',
  'meeting',
  'living',
  'bed',
]

const NON_OCCUPIED_WORDS = new Set([
  'gang',
  'bad',
  'wc',
  'stair',
  'stairs',
  'store',
  'plant',
  'lobby',
  'toilet',
  'shaft',
  'hall',
])

const NON_OCCUPIED_STEMS = [
  'kinderwagen',
  'flur',
  'stiege',
  'treppe',
  'technik',
  'schacht',
  'abstell',
  'lager',
  'garage',
  'vorraum',
  'keller',
  'bade',
  'sanitär',
  'sanitaer',
  'corridor',
  'hallway',
  'technical',
  'storage',
  'bathroom',
  'restroom',
  'utility',
  'circulation',
]

function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^0-9a-zäöüß]+/u)
    .filter((word) => word !== '')
}

/** Which dwelling a room belongs to, not what it is: "Vorraum Wohnung 3". */
const DWELLING_WORDS = new Set(['wohnung', 'wohnungen'])

const ROOM_ENDING = /r(?:aum|äume|aeume)$/

/** How far into a compound the last of the stems reaches; its last part says what the room is, the parts before it what for. */
function reachOf(word: string, stems: readonly string[]): number {
  const named = word.replace(ROOM_ENDING, '')
  return Math.max(
    0,
    ...stems.map((stem) =>
      word.endsWith(stem) ? word.length : named.endsWith(stem) ? named.length : word.startsWith(stem) ? stem.length : 0
    )
  )
}

const UNINFORMATIVE_SPACE_TYPES = new Set(['', 'SPACE', 'INTERNAL', 'USERDEFINED', 'NOTDEFINED'])

/** Whether people stay in the room, by what its name says it is. */
export const isOccupiedSpace = (element: BimElement): boolean => {
  const predefined = (element.predefinedType ?? '').toUpperCase()
  if (!UNINFORMATIVE_SPACE_TYPES.has(predefined)) return false
  const words = nameWords(element.name ?? '').filter((word) => !DWELLING_WORDS.has(word))
  const leading = words.find((word) => /\D/.test(word)) ?? ''
  if (leading === 'wc' || leading.startsWith('abstell')) return false
  const uses = words.map((word) => {
    const occupied = reachOf(word, OCCUPIED_MARKERS)
    const other = NON_OCCUPIED_WORDS.has(word) ? word.length : reachOf(word, NON_OCCUPIED_STEMS)
    return { occupied: occupied > 0 && occupied >= other, other: other > occupied }
  })
  return uses.some((use) => use.occupied) || !uses.some((use) => use.other)
}
