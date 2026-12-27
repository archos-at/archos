// @disk-inputs: ../../configs/knowledge-packs/at.json
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveCorpusFileName, type CorpusFileCandidate } from './resolve-corpus-file'

const stored = (fileName: string, displayTitle: string, state = 'ingested'): CorpusFileCandidate => ({ fileName, displayTitle, state })

const corpus = [
  stored('oib-rl-1-2023-text-ce3ec90728b2.pdf', 'OIB-Richtlinie 1, Ausgabe Mai 2023'),
  stored('oib-rl-1-leitfaden-2023-text-c57e87b2e686.pdf', 'OIB-Richtlinie 1 - Leitfaden, Ausgabe Mai 2023'),
  stored('oib-rl-2-2019-text-4a5eab72c567.pdf', 'OIB-Richtlinie 2, Ausgabe April 2019'),
  stored('oib-rl-2-2023-text-80c174ce27a0.pdf', 'OIB-Richtlinie 2, Ausgabe Mai 2023'),
  stored('oib-rl-2-1-2023-text-5d18b01a22e0.pdf', 'OIB-Richtlinie 2.1, Ausgabe Mai 2023'),
  stored('oib-rl-2-2-2023-text-319b87677421.pdf', 'OIB-Richtlinie 2.2, Ausgabe Mai 2023'),
  stored('oib-rl-2-leitfaden-2023-text-fd4fa825e529.pdf', 'OIB-Richtlinie 2 - Leitfaden, Ausgabe Mai 2023'),
  stored('oib-rl-2-erlaeuterungen-2023-text-e46d560b1ab3.pdf', 'OIB-Richtlinie 2 - Erläuterungen, Ausgabe Mai 2023'),
  stored('aenderungen_oib-rl_2_ausgabe_mai_2023.pdf', 'Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023'),
  stored('oib-rl-6-2023-text-5f3b5c6568db.pdf', 'OIB-Richtlinie 6, Ausgabe Mai 2023'),
  stored('oib-rl-6-2025-text-0a1b2c3d4e5f.pdf', 'OIB-Richtlinie 6, Ausgabe September 2025'),
  stored('oib-begriffsbestimmungen-2023-text-31064066a874.pdf', 'Begriffsbestimmungen, Ausgabe Mai 2023'),
  stored('aenderungen_oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf', 'Änderungen zu OIB-Richtlinie Begriffsbestimmungen, Ausgabe Mai 2023'),
]

describe('resolveCorpusFileName', () => {
  it('opens the Richtlinie a card names, under the name the corpus stores it (#1872)', () => {
    expect(resolveCorpusFileName('OIB-Richtlinie 2', corpus, 'Ausgabe Mai 2023')).toBe('oib-rl-2-2023-text-80c174ce27a0.pdf')
    expect(resolveCorpusFileName('OIB Richtlinie 2.1', corpus)).toBe('oib-rl-2-1-2023-text-5d18b01a22e0.pdf')
    expect(resolveCorpusFileName('OIB-RL 1 (Ausgabe 2023)', corpus)).toBe('oib-rl-1-2023-text-ce3ec90728b2.pdf')
    expect(resolveCorpusFileName('OIB-Richtlinie 2.2', corpus)).toBe('oib-rl-2-2-2023-text-319b87677421.pdf')
  })

  it('opens the Leitfaden when the label asks for it', () => {
    expect(resolveCorpusFileName('OIB-Richtlinie 2 Leitfaden', corpus)).toBe('oib-rl-2-leitfaden-2023-text-fd4fa825e529.pdf')
  })

  it('opens the Begriffsbestimmungen, not their Änderungen', () => {
    expect(resolveCorpusFileName('OIB Begriffsbestimmungen', corpus)).toBe('oib-begriffsbestimmungen-2023-text-31064066a874.pdf')
  })

  it('takes the edition the card names, and the newest one when it names none', () => {
    expect(resolveCorpusFileName('OIB-Richtlinie 2', corpus, 'Ausgabe April 2019')).toBe('oib-rl-2-2019-text-4a5eab72c567.pdf')
    expect(resolveCorpusFileName('OIB-Richtlinie 6', corpus)).toBe('oib-rl-6-2025-text-0a1b2c3d4e5f.pdf')
    expect(resolveCorpusFileName('OIB-Richtlinie 6', corpus, 'Ausgabe Mai 2023')).toBe('oib-rl-6-2023-text-5f3b5c6568db.pdf')
  })

  it('never opens the Erläuterungen or the Änderungen for the Richtlinie itself', () => {
    const notes = corpus.filter((f) => /erlaeuterungen|aenderungen/.test(f.fileName))
    const plain = resolveCorpusFileName('OIB-Richtlinie 2', corpus)
    expect(notes.map((f) => f.fileName)).not.toContain(plain)
  })

  it('returns null for another law, an unknown number and an empty label', () => {
    expect(resolveCorpusFileName('Wiener Bauordnung § 76', corpus)).toBeNull()
    expect(resolveCorpusFileName('OIB-Richtlinie 9', corpus)).toBeNull()
    expect(resolveCorpusFileName('', corpus)).toBeNull()
  })

  it('never resolves to a file the corpus has removed, or one it has no title for', () => {
    expect(resolveCorpusFileName('OIB-Richtlinie 2.1', [stored('oib-rl-2-1-2023-text-5d18b01a22e0.pdf', 'OIB-Richtlinie 2.1, Ausgabe Mai 2023', 'removed')])).toBeNull()
    expect(resolveCorpusFileName('OIB-Richtlinie 2.1', [{ fileName: 'oib-rl-2-1-2023-text-5d18b01a22e0.pdf', state: 'ingested' }])).toBeNull()
  })
})

interface PackRecord {
  type: string
  key: string
  workKey?: string
  editionKey?: string
  form?: string
  designation?: string
  label?: string
}

describe('every text a country pack ships opens from a card that names it', () => {
  const pack = JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'configs', 'knowledge-packs', 'at.json'), 'utf8')) as { records: PackRecord[] }
  const byKey = new Map(pack.records.map((r) => [r.key, r]))
  const texts = pack.records
    .filter((r) => r.type === 'manifestation' && r.form === 'text')
    .map((r) => {
      const edition = byKey.get(r.editionKey ?? '')
      const work = byKey.get(edition?.workKey ?? '')
      return { fileName: `${r.key}-0123456789ab.pdf`, designation: work?.designation ?? '', edition: edition?.label ?? '' }
    })
  const shelf = texts.map((t) => stored(t.fileName, `${t.designation}, ${t.edition}`))

  it('reads the pack', () => {
    expect(texts.length).toBeGreaterThan(10)
  })

  it.each(texts)('$designation, $edition opens $fileName', ({ fileName, designation, edition }) => {
    expect(resolveCorpusFileName(designation, shelf, edition)).toBe(fileName)
  })
})
