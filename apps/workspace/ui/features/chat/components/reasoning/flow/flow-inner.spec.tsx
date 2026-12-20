import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { buildGraph } from './build-graph'
import { edgeEnds, FlowInner } from './flow-inner'
import { spinePath } from './flow-edges'
import { SPINE_Y, GUTTER, SPINE_X, planFan } from './flow-layout'
import { DESKTOP_W, base, card, t } from './reasoning-flow.fixtures'

const graph = () => {
  const layout = planFan(DESKTOP_W, 2)
  return { layout, built: buildGraph({ ...base, answerConfidence: 'high' }, t, layout, [card('a'), card('b')]) }
}

describe('the Herleitung lays itself out before the first paint', () => {
  test('every row stands in the document flow with its nodes, nothing hidden while a library measures', () => {
    const { built, layout } = graph()
    render(<FlowInner built={built} layout={layout} live={false} />)
    const pane = screen.getByTestId('reasoning-flow')
    const rows = pane.querySelectorAll('[data-flow-row]')
    expect([...rows].map((row) => [...row.querySelectorAll('[data-flow-node]')].map((n) => n.getAttribute('data-id')))).toEqual(
      built.rows
    )
    for (const element of [pane, ...pane.querySelectorAll<HTMLElement>('*')]) {
      expect(element.style.opacity).not.toBe('0')
      expect(element.style.visibility).not.toBe('hidden')
      expect(element.style.height).toBe('')
    }
  })

  test('no part of the graph claims the finger scrolling past it', () => {
    const { built, layout } = graph()
    render(<FlowInner built={built} layout={layout} live />)
    const pane = screen.getByTestId('reasoning-flow')
    expect(pane.querySelector('.react-flow__pane')).toBeNull()
    for (const element of [pane, ...pane.querySelectorAll<HTMLElement>('*')]) {
      expect(element.style.touchAction).toBe('')
    }
  })
})

describe('the spine joins the nodes of the boxes the browser laid out', () => {
  const { built } = graph()
  const boxes = new Map([
    ['framing', { left: 0, top: 0, width: 600, height: 80 }],
    ['col-1', { left: 320, top: 120, width: 200, height: 140 }],
    ['findings', { left: 0, top: 300, width: 600, height: 90 }],
  ])

  test('the question runs straight to the Basis, past the documents and never into one', () => {
    expect(built.edges.map((e) => [e.source, e.target])).toEqual([['framing', 'findings']])
    expect(built.edges.some((e) => e.source.includes('col') || e.target.includes('col'))).toBe(false)
  })

  test('a segment leaves one node and enters the next, on the gutter', () => {
    expect(edgeEnds(built.edges[0]!, boxes)).toEqual({
      from: { x: SPINE_X, y: SPINE_Y },
      to: { x: SPINE_X, y: 300 + SPINE_Y },
    })
    expect(spinePath({ x: SPINE_X, y: SPINE_Y }, { x: SPINE_X, y: 310 })).toBe(`M ${SPINE_X},${SPINE_Y} L ${SPINE_X},310`)
  })

  test('every document stands right of the gutter, so the spine passes beside it', () => {
    for (const node of built.nodes.filter((n) => n.type === 'sourceColumn')) {
      expect(node.position.x).toBeGreaterThanOrEqual(GUTTER)
    }
  })
})
