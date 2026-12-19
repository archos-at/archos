// @disk-inputs: ../../configs/sources/at/ris/source.yml
/**
 * @vitest-environment node
 *
 * A Land the question names, read with the names and aliases of the released source law-lookup reads
 * (`context/named-place.ts`), so knowledge-search places the question where law-lookup does.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { territoriesNamedIn } from './named-place'

const RECORD = join(__dirname, '..', '..', '..', '..', '..', 'configs', 'sources', 'at', 'ris', 'source.yml')
const ris = { key: 'at-ris', revisionId: 'r1', country: 'AT', config: parse(readFileSync(RECORD, 'utf8')) as Record<string, unknown> }

describe('the Land a question names', () => {
  it('is the Land by its name', () => {
    expect(territoriesNamedIn('Steiermark: darf ich die Variante mit abgeschlossenem Gang (Tabelle 2b) verwenden?', [ris])).toEqual(['AT-6'])
  })

  it('is the Land by an abbreviation or an adjective law-lookup reads', () => {
    expect(territoriesNamedIn('Brandschutz in Ktn.', [ris])).toEqual(['AT-2'])
    expect(territoriesNamedIn('nach der steiermärkischen Bautechnikverordnung', [ris])).toEqual(['AT-6'])
  })

  it('is every Land named, in the order the question names them', () => {
    expect(territoriesNamedIn('Wien und Ktn.', [ris])).toEqual(['AT-9', 'AT-2'])
  })

  it('is none when the question names no Land or no source reads one', () => {
    expect(territoriesNamedIn('Fluchtweglänge Gebäudeklasse 4', [ris])).toEqual([])
    expect(territoriesNamedIn('Steiermark', [{ ...ris, config: { lookup: {} } }])).toEqual([])
  })
})
