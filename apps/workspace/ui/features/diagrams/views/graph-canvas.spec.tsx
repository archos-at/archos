import { render, screen, within } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GraphCanvas, type GraphSpec } from './graph-canvas'

describe('the canvas, to a screen reader', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  })
  afterEach(() => vi.restoreAllMocks())

  const Step = ({ data }: { data: { label: string } }) => <div>{data.label}</div>
  const build = (): GraphSpec => ({
    nodes: [
      { id: 'a', type: 'step', data: { label: 'Einreichung' }, width: 120 },
      { id: 'b', type: 'step', data: { label: 'Bescheid' }, width: 120 },
    ],
    edges: [{ id: 'e', source: 'a', target: 'b' }],
  })

  it('names the graph and leaves the node text readable inside it', () => {
    render(<GraphCanvas build={build} label="Ablauf" nodeTypes={{ step: Step }} />)
    expect(screen.queryByRole('img', { name: 'Ablauf' })).toBeNull()
    const graph = screen.getByRole('group', { name: 'Ablauf' })
    expect(within(graph).getByText('Einreichung')).toBeInTheDocument()
    expect(within(graph).getByText('Bescheid')).toBeInTheDocument()
  })
})
