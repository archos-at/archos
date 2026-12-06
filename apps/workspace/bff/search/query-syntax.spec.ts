/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { likeFromWildcard, parseSearchText, resolveSearchText, withoutToken } from './query-syntax'

const people = [
  { userId: 'u_thomas', name: 'Thomas Baumeister' },
  { userId: 'u_matthias', name: 'Matthias Bigl' },
  { userId: 'u_juergen', name: 'Jürgen Thomas' },
]
const projects = [
  { id: 'p_holz', name: 'Holzbau Wien' },
  { id: 'p_robs', name: 'robs house' },
]
const resolve = (text: string) => resolveSearchText(parseSearchText(text), { people, projects })

describe('parseSearchText', () => {
  it('reads a file extension written as *.ifc, .ifc, typ:ifc or ifc-Dateien as the file type', () => {
    for (const written of ['*.ifc', '.ifc', '*.IFC', 'typ:ifc', 'dateityp:.ifc', 'ifc-Dateien', 'IFC Modelle']) {
      const parsed = parseSearchText(written)
      expect(parsed.fileTypes, written).toEqual(['ifc'])
      expect(parsed.words, written).toEqual([])
    }
  })

  it('keeps a bare extension a word, because a name holds it too', () => {
    expect(parseSearchText('ifc').fileTypes).toEqual([])
    expect(parseSearchText('ifc').words).toEqual(['ifc'])
  })

  it('reads quotes, German quotes included, as one phrase and a leading minus as an exclusion', () => {
    const parsed = parseSearchText('„Grundriss EG“ Wohnung -Entwurf -"Index A"')
    expect(parsed.phrases).toEqual(['Grundriss EG'])
    expect(parsed.words).toEqual(['Wohnung'])
    expect(parsed.excluded).toEqual(['Entwurf', 'Index A'])
  })

  it('reads * anywhere and ? inside a word as a wildcard, but a question mark ending a question as punctuation', () => {
    expect(parseSearchText('AC20* EP-0?a').patterns).toEqual(['AC20*', 'EP-0?a'])
    const question = parseSearchText('wo steht der Fluchtweg?')
    expect(question.patterns).toEqual([])
    expect(question.words).toEqual(['wo', 'steht', 'der', 'Fluchtweg'])
  })

  it('reads a question ending in ?! or ?. as punctuation, not as a wildcard', () => {
    for (const written of ['wo ist das?!', 'Wand?.']) expect(parseSearchText(written).patterns, written).toEqual([])
  })

  it('reads -*.pdf, -.pdf and -typ:pdf as leaving that file type out, never as a pattern that keeps it', () => {
    for (const written of ['-*.pdf', '-.pdf', '-typ:pdf']) {
      const parsed = parseSearchText(written)
      expect(parsed.excludedFileTypes, written).toEqual(['pdf'])
      expect(parsed.patterns, written).toEqual([])
      expect(parsed.fileTypes, written).toEqual([])
    }
  })

  it('leaves a plan number with a hyphen and a time with a colon as words', () => {
    expect(parseSearchText('EP-05 10:30').words).toEqual(['EP-05', '10:30'])
  })

  it('drops a lone wildcard and a lone hyphen', () => {
    const parsed = parseSearchText('* - Plan')
    expect(parsed.words).toEqual(['Plan'])
    expect(parsed.patterns).toEqual([])
  })
})

describe('resolveSearchText', () => {
  it('turns *.ifc alone into a filter with no text, so the answer is every IFC file', () => {
    const resolved = resolve('*.ifc')
    expect(resolved.fileTypes).toEqual(['ifc'])
    expect(resolved.intent).toBeNull()
    expect(resolved.parts).toEqual([{ kind: 'fileType', token: '*.ifc', value: 'ifc' }])
  })

  it('reads "von" before a member of the office as the uploader, the full name first', () => {
    const full = resolve('Pläne von Thomas Baumeister')
    expect(full.uploaderIds).toEqual(['u_thomas'])
    expect(full.intent?.plain).toBe('Pläne')
    expect(full.parts).toContainEqual({ kind: 'uploader', token: 'von Thomas Baumeister', value: 'Thomas Baumeister' })
    expect(resolve('Pläne von Matthias').uploaderIds).toEqual(['u_matthias'])
  })

  it('gives back a capitalised word after the first name when only the first name is a member', () => {
    const resolved = resolve('von Thomas Plan')
    expect(resolved.uploaderIds).toEqual(['u_thomas', 'u_juergen'])
    expect(resolved.intent?.plain).toBe('Plan')
    expect(resolved.parts).toContainEqual({ kind: 'uploader', token: 'von Thomas', value: 'Thomas Baumeister, Jürgen Thomas' })
  })

  it('keeps the uploader chip to the words it read, punctuation of a word after it included', () => {
    const resolved = resolve('von Matthias Erdgeschoss.')
    expect(resolved.parts).toContainEqual({ kind: 'uploader', token: 'von Matthias', value: 'Matthias Bigl' })
    expect(resolved.intent?.plain).toBe('Erdgeschoss')
  })

  it('reads a quoted name after "von" as the uploader', () => {
    const resolved = resolve('von „Thomas Baumeister“ Statik')
    expect(resolved.uploaderIds).toEqual(['u_thomas'])
    expect(resolved.intent?.plain).toBe('Statik')
    expect(resolved.parts).toContainEqual({ kind: 'uploader', token: 'von "Thomas Baumeister"', value: 'Thomas Baumeister' })
  })

  it('keeps what an exclusion alone leaves out, though there is no text to search', () => {
    const resolved = resolve('*.pdf -Entwurf')
    expect(resolved.intent).toBeNull()
    expect(resolved.excluded).toEqual(['Entwurf'])
    expect(resolved.fileTypes).toEqual(['pdf'])
  })

  it('matches a first or last name, so "Thomas" is everyone called Thomas', () => {
    expect(resolve('von Thomas').uploaderIds).toEqual(['u_thomas', 'u_juergen'])
  })

  it('keeps "von" and a name nobody in the office has as words to search for', () => {
    const resolved = resolve('Stellungnahme von MA37')
    expect(resolved.uploaderIds).toBeNull()
    expect(resolved.intent?.plain).toBe('Stellungnahme MA37')
    expect(resolved.parts).toEqual([])
  })

  it('narrows to a project by part of its name, and keeps an unknown project as words', () => {
    expect(resolve('projekt:holzbau Statik').projectIds).toEqual(['p_holz'])
    expect(resolve('projekt:"robs house"').projectIds).toEqual(['p_robs'])
    const unknown = resolve('projekt:Schulbau')
    expect(unknown.projectIds).toBeNull()
    expect(unknown.intent?.plain).toBe('Schulbau')
  })

  it('asks the full text with phrases quoted and exclusions minused, the plain text without them', () => {
    const resolved = resolve('"Grundriss EG" Wohnung -Entwurf AC2*')
    expect(resolved.intent).toMatchObject({
      plain: 'Wohnung Grundriss EG AC2',
      query: 'Wohnung "Grundriss EG" AC2 -Entwurf',
      nameTerms: ['Wohnung', 'Grundriss EG'],
      phrases: ['Grundriss EG'],
      excluded: ['Entwurf'],
      patterns: ['AC2*'],
    })
  })

  it('leaves the stop words out of the name match, so "Plan für das EG" still finds "Plan_EG.pdf"', () => {
    expect(resolve('Plan für das EG').intent?.nameTerms).toEqual(['Plan', 'EG'])
  })

  it('highlights the words, phrases and wildcard cores, never the syntax', () => {
    expect(resolve('*.pdf "Index A" AC20* -alt').terms).toEqual(['Index A', 'AC20'])
  })
})

describe('likeFromWildcard', () => {
  it('turns * and ? into LIKE wildcards and escapes LIKE’s own', () => {
    expect(likeFromWildcard('AC20*')).toBe('AC20%')
    expect(likeFromWildcard('EP-0?')).toBe('EP-0_')
    expect(likeFromWildcard('100%_*')).toBe('100\\%\\_%')
  })
})

describe('withoutToken', () => {
  it('takes one written token out of the query and tidies the spaces', () => {
    expect(withoutToken('Grundriss *.ifc EG', '*.ifc')).toBe('Grundriss EG')
    expect(withoutToken('Pläne von Thomas', 'von Thomas')).toBe('Pläne')
  })

  it('takes the token out where it stands whole, never a piece of another token', () => {
    expect(withoutToken('typ:ifc ifc', 'ifc')).toBe('typ:ifc')
    expect(withoutToken('*.ifc .ifc', '.ifc')).toBe('*.ifc')
    expect(withoutToken('von „Anna Müller“ Plan', 'von "Anna Müller"')).toBe('Plan')
  })
})
