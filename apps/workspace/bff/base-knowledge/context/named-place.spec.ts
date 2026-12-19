// @disk-inputs: ../../configs/sources/at/ris/source.yml, ../../tests/fixtures/base-knowledge/territory_mentions.json
/**
 * @vitest-environment node
 *
 * A Land a knowledge-search query names, read with the source's names and aliases and the shared place words
 * (`configs/places/place-words.json`), the same cases law-lookup's reader holds
 * (`tests/fixtures/base-knowledge/territory_mentions.json`); the query is placed there only when it asks about that
 * one Land as its place.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { namedPlaces } from './named-place'

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const RECORD = join(ROOT, 'configs', 'sources', 'at', 'ris', 'source.yml')
const CASES = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'base-knowledge', 'territory_mentions.json'), 'utf8')) as { text: string; named: string[]; places: string[]; place: string | null }[]
const ris = { key: 'at-ris', revisionId: 'r1', country: 'AT', config: parse(readFileSync(RECORD, 'utf8')) as Record<string, unknown> }
const NAMES = (ris.config.lookup as { territory: { names: Record<string, string> } }).territory.names

describe('the Land a knowledge-search query names', () => {
  it.each(CASES)('$text', ({ text, named, places, place }) => {
    const read = namedPlaces(text, [ris])
    expect(read.mentioned.map((mention) => mention.choice)).toEqual(named)
    expect(read.asked.map((mention) => mention.choice)).toEqual(places)
    expect(read.place ? NAMES[read.place] : null).toEqual(place)
  })

  it('places a read whose place argument is a Land’s name, as a search printed it', () => {
    expect(namedPlaces('Steiermark', [ris], true).place).toBe('AT-6')
  })

  it('reads nothing where no source carries a territory', () => {
    expect(namedPlaces('in Steiermark', [{ ...ris, config: { lookup: {} } }])).toEqual({ place: null, mentioned: [], asked: [] })
  })
})
