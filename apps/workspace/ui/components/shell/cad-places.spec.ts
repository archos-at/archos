/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { dictionaries } from '@/i18n/dictionaries'
import { CAD_PLACES, type CadPlace } from './cad-places'

function strings(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]]
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) => strings(value, path ? `${path}.${key}` : key))
  }
  return []
}

const places = Object.entries(CAD_PLACES) as [CadPlace, (typeof CAD_PLACES)[CadPlace]][]

describe('the places of the CAD program in the workspace', () => {
  it.each(Object.entries(dictionaries))('each have a name of their own in %s', (_locale, dictionary) => {
    const names = places.map(([, place]) => dictionary.cad.places[place.title.replace('places.', '') as CadPlace])
    expect(names.every((name) => typeof name === 'string' && name.length > 0)).toBe(true)
    expect(new Set(names).size).toBe(places.length)
  })

  it.each(Object.entries(dictionaries))('lend their names in %s to nothing else', (_locale, dictionary) => {
    const names = new Set(Object.values(dictionary.cad.places))
    const borrowed = strings(dictionary)
      .filter(([path, value]) => !path.startsWith('cad.places.') && names.has(value))
      .map(([path]) => path)
    expect(borrowed).toEqual([])
  })

  it('are each one page, or one part of a page', () => {
    const paths = places.map(([, place]) => place.path)
    expect(new Set(paths).size).toBe(paths.length)
  })
})
