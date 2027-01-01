import { expect, it } from 'vitest'
import { keptTogether } from './values'

const shown = (text: string): string => keptTogether(text).replaceAll('\u00A0', '~')

it.each([
  ['Trennwände auf EI 90 setzen', 'Trennwände auf EI~90 setzen'],
  ['2 × EI 60 → EI 90; 1 × leer', '2~×~EI~60 → EI~90; 1~×~leer'],
  ['Außenwände bekommen AW 38 HLZ + 14 WDVS', 'Außenwände bekommen AW~38~HLZ + 14~WDVS'],
  ['Rw 37 dB, 20 cm Stahlbeton', 'Rw~37~dB, 20~cm Stahlbeton'],
  ['1 Raum, 1 Stütze', '1~Raum, 1~Stütze'],
  ['Die Türliste auf Plan 204 wird neu gesetzt', 'Die Türliste auf Plan~204 wird neu gesetzt'],
])('keeps a value in one piece: %s', (text, kept) => expect(shown(text)).toBe(kept))
