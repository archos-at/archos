import { describe, expect, it } from 'vitest'
import { ROVING_NAME, typeAheadTarget } from './use-roving-focus'

const item = (name: string): HTMLElement => {
  const element = document.createElement('div')
  element.setAttribute(ROVING_NAME, name)
  return element
}

describe('typing a name jumps to it, as in Finder', () => {
  const items = ['Abgabe', 'Bescheide', 'Brandschutz.pdf', 'Plan 10.pdf', 'Plan 2.pdf'].map(item)
  const [abgabe, bescheide, brandschutz, plan10] = items

  it('one letter goes to the next name that starts with it, wrapping round', () => {
    expect(typeAheadTarget(items, abgabe!, 'b')).toBe(bescheide)
    expect(typeAheadTarget(items, bescheide!, 'b')).toBe(brandschutz)
    expect(typeAheadTarget(items, brandschutz!, 'b')).toBe(bescheide)
  })

  it('a typed run narrows to the name it spells, from the item in focus, case aside', () => {
    expect(typeAheadTarget(items, abgabe!, 'BR')).toBe(brandschutz)
    expect(typeAheadTarget(items, abgabe!, 'plan 1')).toBe(plan10)
    expect(typeAheadTarget(items, abgabe!, 'xyz')).toBeNull()
  })
})
