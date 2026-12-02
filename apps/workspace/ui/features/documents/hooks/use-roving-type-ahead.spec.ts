import { describe, expect, it } from 'vitest'
import { ROVING_NAME, typeAheadTarget } from './use-roving-focus'

const item = (name: string): HTMLElement => {
  const element = document.createElement('div')
  element.setAttribute(ROVING_NAME, name)
  return element
}

describe('typing a name jumps to it, as in Finder', () => {
  const items = ['Archive', 'Budget', 'Brief.pdf', 'Plan 10.pdf', 'Plan 2.pdf'].map(item)
  const [archive, budget, brief, plan10] = items

  it('one letter goes to the next name that starts with it, wrapping round', () => {
    expect(typeAheadTarget(items, archive!, 'b')).toBe(budget)
    expect(typeAheadTarget(items, budget!, 'b')).toBe(brief)
    expect(typeAheadTarget(items, brief!, 'b')).toBe(budget)
  })

  it('a typed run narrows to the name it spells, from the item in focus, case aside', () => {
    expect(typeAheadTarget(items, archive!, 'BR')).toBe(brief)
    expect(typeAheadTarget(items, archive!, 'plan 1')).toBe(plan10)
    expect(typeAheadTarget(items, archive!, 'xyz')).toBeNull()
  })
})
