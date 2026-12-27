import { describe, expect, it } from 'vitest'
import type { FilesPageWords } from '@/lib/files-contract/types.generated'
import { regionsOfQuote, standsIn } from './find-quote'

const run = (text: string, x: number, y: number, turn = 0) => ({ text, x, y, size: 10, turn })
const page = (...words: FilesPageWords['words']): FilesPageWords => ({ width: 600, height: 800, unit: 1, printed: words.length, widened: false, words })

describe('a quote compared with a page', () => {
  it('is found over a line break, a hyphenated word and other quotation marks', () => {
    expect(standsIn('Die nutzbare Lauf-\nbreite von „Haupttreppen“ beträgt', 'Laufbreite von "Haupttreppen"')).toBe(true)
  })

  it('is found in order around what it leaves out', () => {
    const text = 'Die Laufbreite von Haupttreppen muss, gemessen zwischen den Handläufen, 1,20 m betragen.'
    expect(standsIn(text, 'Die Laufbreite von Haupttreppen muss [...] 1,20 m betragen')).toBe(true)
    expect(standsIn(text, '1,20 m betragen [...] Die Laufbreite von Haupttreppen')).toBe(false)
  })

  it('is not found when a figure, a comparison or a "nicht" differs', () => {
    const text = 'Die Fluchtweglänge darf ≤ 40 m sein, die Breite nicht unter 1,20 m.'
    expect(standsIn(text, 'die Breite nicht unter 120 m')).toBe(false)
    expect(standsIn(text, 'Die Fluchtweglänge darf ≥ 40 m sein')).toBe(false)
    expect(standsIn(text, 'die Breite unter 1,20 m')).toBe(false)
  })

  it('never says yes to a quote without words', () => {
    expect(standsIn('anything', '...')).toBe(false)
  })
})

describe('the place of a quote', () => {
  it('is one box per line, holding only the quoted part of a line', () => {
    const marks = regionsOfQuote(page(run('Allgemeines', 100, 60), run('Die Laufbreite von Haupttreppen', 300, 100), run('beträgt mindestens 1,20 m.', 280, 114)), 'Haupttreppen beträgt mindestens')
    expect(marks).toHaveLength(2)
    const [first, second] = marks ?? []
    expect(first?.box[0]).toBeGreaterThan(0.5)
    expect(first?.box[1]).toBeCloseTo((100 - 6.25) / 800)
    expect(second?.box[0]).toBeLessThan(0.4)
  })

  it('is found where the file prints its runs out of order', () => {
    expect(regionsOfQuote(page(run('zweite Zeile hier', 100, 120), run('Erste Zeile und', 100, 100)), 'Erste Zeile und zweite Zeile')).toHaveLength(2)
  })

  it('stands upright for a text written up the sheet', () => {
    const [mark] = regionsOfQuote(page(run('Schnitt A-A', 300, 400, 270)), 'Schnitt A-A') ?? []
    const [x0, y0, x1, y1] = mark?.box ?? [0, 0, 0, 0]
    expect((y1 - y0) * 800).toBeGreaterThan((x1 - x0) * 600)
  })

  it('is nowhere on a page without the words', () => {
    expect(regionsOfQuote(page(run('Etwas anderes', 100, 100)), 'Die Laufbreite')).toBeNull()
  })
})
