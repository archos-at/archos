import { describe, expect, it } from 'vitest'
import { drawnCardsOf } from './drawn-cards'

const drawing = { type: 'calculation', title: 'Haus B', reference: { document: 'ÖNORM B 5371', section: '7.2', excerpt: 'Der Wortlaut der Norm.' } }

describe('drawnCardsOf', () => {
  it('keeps the cards that draw a figure, single or on a surface, and leaves the rest', () => {
    const surface = { type: 'surface', components: [{ id: 'a', component: 'calculation' }] }
    const words = { type: 'surface', components: [{ id: 'a', component: 'Text' }] }
    const kept = drawnCardsOf([drawing, surface, words, { type: 'memory_proposal' }, null, 'x'])
    expect(kept.map((card) => card.type)).toEqual(['calculation', 'surface'])
    expect(drawnCardsOf(undefined)).toEqual([])
  })

  it('names the standard and its clause and leaves its words out, however deep they lie', () => {
    const surface = { type: 'surface', components: [{ id: 'a', component: 'calculation', checks: [{ reference: drawing.reference }] }] }
    const kept = drawnCardsOf([drawing, surface])
    expect(JSON.stringify(kept)).not.toContain('Wortlaut')
    expect(kept[0]).toMatchObject({ reference: { document: 'ÖNORM B 5371', section: '7.2', excerpt: null } })
  })
})
