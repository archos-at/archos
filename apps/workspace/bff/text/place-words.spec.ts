import { describe, expect, it } from 'vitest'
import { MAX_PLACE_WORDS, placeWords } from './place-words'

const at = '{page=1 x=0.4 y=0.2}'
const wordsOf = (answer: string) => Object.fromEntries(placeWords(answer))

describe('placeWords', () => {
  it('gives the sentence that names the place, without its letter', () => {
    expect(wordsOf(`Zwei Stellen fallen auf. Die Tür :place[A]${at} ist nur 80 cm breit. Der Rest passt.`)).toEqual({
      A: 'Die Tür ist nur 80 cm breit',
    })
  })

  it('keeps the first naming when a letter comes again', () => {
    expect(wordsOf(`Die Tür :place[A]${at} ist zu schmal.\n\nBei :place[A] fehlt ein Maß.`)).toEqual({ A: 'Die Tür ist zu schmal' })
  })

  it('keeps the letters of a sentence that names several places', () => {
    const words = 'Die Türen A und B sind zu schmal'
    expect(wordsOf(`Die Türen :place[A]${at} und :place[B]${at} sind zu schmal.`)).toEqual({ A: words, B: words })
  })

  it('reads a list line and a table row, whatever they are marked with', () => {
    expect(wordsOf(`- **:place[A]${at}**: Tür zum Gang, *80 cm*`)).toEqual({ A: 'Tür zum Gang, 80 cm' })
    expect(wordsOf(`| Stelle | Bauteil |\n| --- | --- |\n| :place[B]${at} | Trennwand |`)).toEqual({ B: 'Trennwand' })
  })

  it('says of a place in a table what the row says of it, with its name where both fit', () => {
    const row = (cells: string) => wordsOf(`| Stelle | Befund |\n|---|---|\n| ${cells} |`)
    expect(row(`Tür zum Bad :place[A]${at} | Lichte Breite **70 cm**. Nötig sind 80 cm.`)).toEqual({ A: 'Tür zum Bad · Lichte Breite 70 cm' })
    expect(row(`Wand zwischen dem Gang und dem Stiegenhaus :place[A]${at} | Kein Durchgang ist eingezeichnet. Der Fluchtweg endet hier.`)).toEqual({
      A: 'Kein Durchgang ist eingezeichnet',
    })
    const both = 'Beide schlagen in den Gang auf'
    expect(row(`Tür zu Top 1 :place[C]${at} und Tür zu Top 2 :place[D]${at} | ${both}.`)).toEqual({ C: both, D: both })
  })

  it('ends no sentence at an ordinal, an abbreviation or a decimal', () => {
    expect(wordsOf(`Im 1. OG misst die Tür :place[A]${at} z. B. 0.80 m.`)).toEqual({ A: 'Im 1. OG misst die Tür z. B. 0.80 m' })
  })

  it('leaves sources out', () => {
    expect(wordsOf(`Die Tür :place[A]${at} ist zu schmal [1, 2]:cite[OIB 4]{document="oib-4" page=3}.`)).toEqual({ A: 'Die Tür ist zu schmal' })
  })

  it('cuts a long sentence between words', () => {
    const { A } = wordsOf(`Die Wohnungseingangstür :place[A]${at} hat laut Plan eine lichte Durchgangsbreite von nur achtzig Zentimetern.`)
    expect(A).toBe('Die Wohnungseingangstür hat laut Plan eine lichte…')
    expect(A.length).toBeLessThanOrEqual(MAX_PLACE_WORDS + 1)
  })

  it('has nothing for a letter that stands alone', () => {
    expect(wordsOf(`:place[A]${at}`)).toEqual({})
    expect(wordsOf('Ohne Stelle.')).toEqual({})
  })
})
