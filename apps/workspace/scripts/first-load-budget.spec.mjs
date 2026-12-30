import { describe, expect, it } from 'vitest'
import { budgetFor, firstLoadOf, overBudget } from './first-load-budget.mjs'

const sizeOf = (chunk) => ({ 'a.js': 100_000, 'b.js': 50_000 })[chunk]

describe('the first-load budget', () => {
  it('adds up the scripts of a route and leaves the previews out', () => {
    const routes = [
      { route: '/g', firstLoadChunkPaths: ['a.js', 'b.js'] },
      { route: '/auth/error', firstLoadChunkPaths: ['a.js'] },
      { route: '/dev/cards', firstLoadChunkPaths: ['b.js'] },
    ]
    expect(firstLoadOf(routes, sizeOf)).toEqual({ '/auth/error': 100, '/g': 150 })
  })

  it('names a route that outgrew its budget and one that has none', () => {
    expect(overBudget({ '/g': 151, '/auth/error': 100, '/new': 20 }, { '/g': 150, '/auth/error': 100 })).toEqual([
      '/g loads 151 kB, over its 150 kB.',
      '/new loads 20 kB and has no budget yet.',
    ])
  })

  it('leaves room for a small change when it is written anew', () => {
    expect(budgetFor({ '/g': 100 })).toEqual({ '/g': 103 })
  })
})
