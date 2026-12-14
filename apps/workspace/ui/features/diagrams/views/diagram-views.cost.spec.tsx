import { render, screen } from '@/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MapModel, ScheduleModel } from '../model'
import type { GraphSpec } from './graph-canvas'

const builds: ((width: number) => GraphSpec)[] = []
vi.mock('./graph-canvas', () => ({
  GraphCanvas: ({ build }: { build: (width: number) => GraphSpec }) => {
    builds.push(build)
    build(800)
    return null
  },
}))

import { MapDiagram, ScheduleDiagram } from './diagram-views'

afterEach(() => {
  builds.length = 0
  vi.restoreAllMocks()
})

const MAP: MapModel = {
  kind: 'map',
  root: {
    id: 'root',
    label: 'OIB-RL 2',
    children: [{ id: 'root.0', label: 'Allgemein', children: [] }],
  },
}

describe('a map view', () => {
  it('shows the outline in a narrow column, without the graph', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    render(<MapDiagram model={MAP} label="Karte" />)
    expect(builds).toHaveLength(0)
    expect(screen.getAllByRole('list').length).toBeGreaterThan(0)
  })
})

describe('a schedule', () => {
  it('names the last day a task covers, not mermaid’s exclusive end', () => {
    const model: ScheduleModel = {
      kind: 'schedule',
      sections: [
        {
          label: '',
          tasks: [
            { label: 'Vorprüfung', start: '2026-10-01', end: '2026-10-15', milestone: false },
          ],
        },
      ],
    }
    render(<ScheduleDiagram model={model} />)
    expect(screen.getByText('01.10.–14.10.')).toBeInTheDocument()
  })
})
