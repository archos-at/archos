import { afterEach, describe, expect, it } from 'vitest'
import { rememberToldOfCopying, toldOfCopying } from './told-of-copying'

describe('what this computer was told is copied', () => {
  afterEach(() => window.localStorage.clear())

  it('remembers each model once, across pages, and reads anything else it finds as nothing told', () => {
    rememberToldOfCopying('m1')
    rememberToldOfCopying('m1')
    expect([...rememberToldOfCopying('m2')]).toEqual(['m1', 'm2'])
    expect([...toldOfCopying()]).toEqual(['m1', 'm2'])
    window.localStorage.setItem('cad-copying-told', 'not json')
    expect(toldOfCopying().size).toBe(0)
  })
})
