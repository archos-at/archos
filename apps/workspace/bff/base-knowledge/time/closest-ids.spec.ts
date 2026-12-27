// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { closestIds } from './closest-ids'

const IDS = ['work:bo-wien', 'work:oib-rl-2', 'work:oib-rl-2-1', 'work:oib-rl-6', 'work:stmk-btv', 'work:wbtv']

describe('closestIds', () => {
  it('finds a work id under a guessed country prefix', () => {
    expect(closestIds('work:at-oib-rl-2', IDS)).toEqual(['work:oib-rl-2'])
  })

  it('finds a work id with its words turned round', () => {
    expect(closestIds('work:at-wien-bo', IDS)).toContain('work:bo-wien')
  })

  it('names nothing when no id is near, and never the id asked', () => {
    expect(closestIds('work:hoai', IDS)).toEqual([])
    expect(closestIds('work:wbtv', IDS)).not.toContain('work:wbtv')
  })

  it('names at most three', () => {
    expect(closestIds('work:oib-rl', IDS).length).toBeLessThanOrEqual(3)
  })
})
