import { describe, expect, it } from 'vitest'
import { phraseSimilarity } from './phrase-similarity'

const similar = phraseSimilarity({
  members: ['who works on this project', 'wer arbeitet am Projekt mit'],
  export: ['send the list as a spreadsheet', 'Liste als Tabelle verschicken'],
})

describe('how alike a question and the known phrases are', () => {
  it('finds a phrase again word for word', () => {
    expect(similar('who works on this project').get('members')?.[0]).toBeCloseTo(1)
  })

  it('holds against another ending of the same word', () => {
    const scores = similar('Mitarbeiter im Projekt')
    expect(scores.get('members')?.[0] ?? 0).toBeGreaterThan(scores.get('export')?.[0] ?? 0)
  })

  it('reads umlauts and capitals as the search does', () => {
    const doors = phraseSimilarity({ doors: ['Türen zählen'] })
    expect(doors('TUEREN ZAEHLEN').get('doors')?.[0]).toBeCloseTo(doors('türen zählen').get('doors')?.[0] ?? 0)
  })

  it('gives every phrase of a key, the closest first', () => {
    const scores = similar('wer arbeitet am project').get('members') ?? []
    expect(scores).toHaveLength(2)
    expect(scores[0]).toBeGreaterThanOrEqual(scores[1] as number)
  })

  it('knows nothing of a question that shares no letters with a phrase', () => {
    expect(similar('xyz').size).toBe(0)
    expect(similar('').size).toBe(0)
  })
})
